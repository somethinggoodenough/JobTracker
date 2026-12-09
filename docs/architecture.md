# 架构说明

本文说明代码如何组织、各部分可以依赖谁，以及加功能时改哪里。职位的抓取、去重、保留和筛选规则见 [职位流水线](design/job-pipeline.md)。

## 总览

模块化单体（[ADR 0001](adr/0001-modular-monolith.md)）：一个 npm 包，一个 Cloudflare Worker，加上两个本地 Node 进程。业务代码按功能分模块，模块之间的依赖由 ESLint 检查。

```text
src/
├── app/            路由层：页面、API 路由、仪表盘外壳。不放业务逻辑和 SQL
├── modules/        业务模块（下表）
├── platform/       运行时适配：Worker env、D1/R2、配置、HTTP 错误映射
├── shared/         与业务无关：UI 基础组件、i18n、取消/超时等工具
└── entrypoints/    三个进程入口
db/                 schema.ts 与 migrations/
tests/              单元测试（*.test.mjs）、integration/、smoke/
tools/              dev/（本地启动）、db/（迁移）、sources/（来源维护）、maintenance/、repro/
```

## 三个进程

| 入口 | 运行环境 | 作用 |
| --- | --- | --- |
| `src/entrypoints/worker.ts` | Cloudflare Worker（本地由 wrangler 运行） | 网站与 API。每个请求先把 Worker env 交给 `platform/cloudflare/env.ts` |
| `src/entrypoints/local-crawler.ts` | Node（`tools/dev/local-crawler-supervisor.mjs` 启动、健康检查、自动重启） | 执行目录内置来源的抓取，详情缓存在 `.wrangler/state/crawl-details.sqlite` |
| `src/entrypoints/scheduler.ts` | Node（`npm run scheduler`） | 每小时 `POST /api/sync` |

`npm start` 运行 `tools/dev/start-local.mjs`：启动抓取进程，再用 wrangler 启动 Worker，并把抓取进程的端口和密钥作为 Worker 变量传入。

## 模块

每个模块的结构相同：

| 目录 | 内容 | 可被谁使用 |
| --- | --- | --- |
| `domain/` | 纯类型与纯函数，无 IO，浏览器也能运行 | 任何地方，包括其他模块和 UI |
| `server/` 等 | 读写 D1、调用外部服务（`server/`、`rules/`、`budget/`、`llm/`、`engine/`、`adapters/`） | 只在本模块内 |
| `ui/` | React 客户端组件、`messages.ts`（本模块的英文词条） | app 层和其他模块的 UI |
| `index.ts` | 服务端公开 API | 路由、其他模块的服务端代码；UI 只能从这里引入类型 |

| 模块 | 负责 | 允许依赖 |
| --- | --- | --- |
| `catalog` | 静态参考数据：来源目录、公司抓取配置、公司所属国家（`data/*.json`） | — |
| `crawling` | 从外部网站取得 `JobRecord[]`：46 个适配器、URL 识别、发布日期窗口、无日期职位台账、详情缓存、限流 | catalog |
| `screening` | 抓取设置与由它推导的本地初筛规则、AI 打标签（固定规则 + 判断说明）与引文校验、错峰审核、本地规则抽样检查、候选队列、每日额度、费用、筛选设置、LLM 供应商 | crawling、catalog |
| `jobs` | 读取已通过的职位：查询、分页、统计、显示范围与默认范围、每个职位的推荐简历与匹配度 | crawling、screening、catalog、resumes |
| `sources` | 来源增删、验证、从目录导入 | crawling、catalog、sync |
| `sync` | 一次同步的编排：运行锁、保留期清理、逐来源抓取、入库（`ingest.ts`）、候选审核、进度与历史、取消 | crawling、screening、jobs、catalog、sources |
| `applications` | 申请记录、状态时间线、职位与简历快照、申请分析 | jobs、resumes、screening |
| `resumes` | 简历库、PDF 存取 | screening（只用匹配度的类型） |

依赖表写在 `eslint.config.mjs` 的 `allowedDependencies`，新增模块时必须加一行，否则 lint 直接报错。

## 依赖规则（`npm run lint` 强制）

- 跨模块只能用 `@/modules/<name>`（index）、`@/modules/<name>/domain/...`，或从 UI 引用 `@/modules/<name>/ui/...`。
- 模块不能引用 `@/app`。app 层需要的数据通过 props 或参数传进模块（例如 `JobsPage` 的 props）。
- `domain/` 只能引用其他模块的 `domain/`，不能引用 `@/platform` 或 `node:*`。
- `shared/` 是最底层，不能引用模块、platform 或 app。唯一的 `node:` 例外是 `node:async_hooks`。
- UI（`ui/` 与 `src/app/**/*.tsx`）只能从模块 index 引入类型，不能引入 `server/` 等服务端目录或 `@/platform`。这样服务端代码不会被打进浏览器包。
- 只有 `platform/cloudflare/wait-until.ts` 可以 `import "cloudflare:workers"`。其余代码通过 `platform/cloudflare/env.ts` 读取 Worker env，所以每个模块都能在 Node 中加载：本地抓取进程和测试都依赖这一点。
- 跨目录两级以上的相对路径一律改用 `@/...`。

## 一次请求

```text
src/app/api/jobs/route.ts        解析参数，调用 listJobs(getD1(), url)
  → @/modules/jobs (index)
  → jobs/server/job-service.ts   SQL 只在 server/ 中
  ← 返回数据；预期内的失败抛 AppError(status, message)
  → platform/http/handle.ts      AppError → JSON 错误与状态码
```

## 一次同步

```text
POST /api/sync → sync/server/orchestrator.ts runSync
  ├─ run-lock.ts      建立运行记录与心跳（同一时间只能有一次同步）
  ├─ retention.ts     保留期清理（天数来自求职偏好）
  ├─ crawl-client.ts  内置来源交给本地抓取进程，其余在 Worker 内 crawlSource()
  │     └─ crawling/crawl-source.ts → adapters/registry.ts → 具体适配器
  ├─ ingest.ts        去重、粗筛、缓存、候选入队、写 jobs
  └─ screening        AI 分类（llm/provider.ts → llm/deepseek.ts），受每日额度限制
```

## 扩展点

### 新增一个招聘来源适配器

1. 新建 `src/modules/crawling/adapters/<ats|company>/<name>.ts`，导出 `adapter = defineAdapter({ id, match?, fetchUrl?, crawl })`。
   - `id` 会存进 `sources.adapter`，发布后不能改名。
   - 只能通过特定 URL 识别的来源写 `match`。
   - 公司专用适配器通过 `ctx.account` 拿到目录中的租户参数。
2. 在 `adapters/registry.ts` 的数组里加一行。数组顺序就是 URL 自动识别的优先级。
3. 在 `tests/` 加测试，用 `globalThis.fetch` mock 返回录制的响应。
4. 在 `src/modules/catalog/data/` 的来源目录和公司配置里加条目。`tests/catalog.test.mjs` 会检查适配器 ID 是否存在。
5. 启动本地网站后，在「招聘来源」页点验证，或运行 `tools/sources/` 下的验证脚本。

`tests/adapter-baseline.test.mjs` 锁定了已有适配器 ID 和 234 个目录 URL 的识别结果。新增适配器后，把新 ID 加进 `tests/fixtures/adapter-baseline.json`。

### 新增一个 LLM 供应商

在 `src/modules/screening/llm/` 实现 `LlmProvider`（一次 HTTP 请求，把响应规范化为 `ChatResult`），然后通过 `createJobClassifier(db, { ..., provider })` 传入。重试、超时、每日额度、校验和缓存都在 classifier 中，与供应商无关。读取新 env 变量的代码放在 `platform/config.ts`。

### 新增一个功能模块（例如面试准备）

1. 建 `src/modules/interviews/{domain,server,ui}/` 与 `index.ts`，在 `eslint.config.mjs` 的 `allowedDependencies` 加一行。
2. 页面：`src/app/(dashboard)/interviews/page.tsx` 渲染一个 view。需要外壳状态（通知、同步状态等）时，在 `src/app/(dashboard)/views.tsx` 中通过 `useDashboard()` 取值，作为 props 传给模块 UI。
3. 导航：`src/app/(dashboard)/nav.ts` 加一项。
4. 接口：`src/app/api/interviews/route.ts` 调用模块 index 中的服务。
5. 文案：`src/modules/interviews/ui/messages.ts`，再在 `src/app/messages.ts` 合并（重复的 key 会直接报错）。
6. 数据表：改 `db/schema.ts`，运行 `npm run db:generate` 与 `npm run db:migrate`。

## 前端约定

React hooks 的 lint 规则（`set-state-in-effect`、`refs`、`purity`）全部是 error。对应写法：

- 取数据用 `src/shared/ui/use-api.ts` 的 `useApi(url, version)`，改 `version` 触发重新读取；写请求用 `sendJson`。
- localStorage 和其他外部状态用 `useLocalStorage` / `useSyncExternalStore`，不在 effect 里 setState。
- 渲染中不调用 `Date.now()`：用接口返回的 `now`，或 `useState(() => Date.now())`。
- 能从 props 推导的状态直接推导，不在 effect 里重置。
- 页面状态写进 URL 时，只在查询串真的变化时调用 `history.replaceState`；vinext 路由会响应它，无条件调用会死循环。
- 新的中文文案 `t("…")` 要在模块 `ui/messages.ts` 中加英文，`tests/i18n.test.mjs` 会检查。

## 质量检查

| 命令 | 内容 | CI |
| --- | --- | --- |
| `npm run typecheck` | TypeScript | ✓ |
| `npm run lint` | ESLint，含上面的依赖规则 | ✓ |
| `npm test` | 单元测试，含适配器基线、目录校验、i18n 合并 | ✓ |
| `npm run build` | vinext 构建 | ✓ |
| `npm run smoke -- <url>` | 6 个页面加 12 个只读接口，与 `tests/smoke/baseline.json` 的字段结构比较 | 本地 |
| `npm run test:integration -- <url>` | 浏览器与接口集成检查，会写入并清理测试数据 | 本地 |

## 已知遗留问题

- **sync 编排器未完全拆分。** `orchestrator.ts` 的逐来源循环和候选审核共享约 15 个可变计数与错误状态，并且被多个并发 worker 同时读写。拆分需要先引入显式的 run state 对象，留作后续工作。运行锁和保留期清理已经拆出。
- **集成测试的数据隔离。** 测试会写入并清理自己的记录，但仍然作用于目标实例。测试必须显式传地址（`tests/support/base-url.mjs`），请使用测试实例。
