# Job Radar 架构重构执行计划

| 项目 | 内容 |
| --- | --- |
| 状态 | 已执行（2026-12-07），执行记录与偏差见文末 |
| 日期 | 2026-12-06 |
| 基线 | `main` @ `069d53b`（Remove Planner and its application integrations） |
| 范围 | 仓库目录结构、模块边界、扩展点、工具链与护栏 |
| 不变 | 对外行为、API 路径与返回结构、数据库表结构（Planner 遗留表除外，见待决问题）、环境变量名 |

---

## 0. 摘要

现在的问题不是代码量大（约 50 万字节），而是**没有边界**：56 个文件平铺在 `lib/`，按“哪一轮加的”命名（`additional-crawlers`、`expanded-crawlers`），API 路由里直接写 SQL，一个 54 KB 的 `app/job-radar.tsx` 承载 5 个页面中的 3 个。每加一个功能都要横跨多个无关文件。

目标是一个**模块化单体（modular monolith）**：仍是一个 npm 包、一个 Worker 部署，但按业务功能切成模块，每个模块自带领域类型、服务端逻辑、UI 与测试，模块之间只通过公开入口互相调用，并由 lint 规则强制。三个最常见的扩展点各自成为插件式接口：

1. **招聘来源适配器**：一个来源一个文件，注册一行，不再修改联合类型和 URL 识别分支。
2. **LLM 供应商**：DeepSeek 变成一个 `LlmProvider` 实现，直接为 BACKLOG 里的混元 Hy4 Flash 评估铺路。
3. **功能模块**：新功能 = 新建一个 `src/modules/<name>/` + 路由文件，不碰其他模块。

执行分 7 个阶段，每个阶段一个独立 PR，都要求**行为不变**、可单独回滚：

| 阶段 | 内容 | 规模 | 风险 |
| --- | --- | --- | --- |
| P0 | 安全网：基线、类型检查、冒烟测试、CI、技术验证 | S | 低 |
| P1 | 清理死代码、文档归位、迁移脚本化 | S | 低 |
| P2 | 建立骨架：`src/`、`platform/`、`shared/`、进程入口、替换自制 TS 加载器 | M | 中 |
| P3 | 抓取适配器插件化（收益最大） | L | 中高 |
| P4 | 后端业务模块化：repository + service，路由变薄，LLM 供应商接口 | L | 中 |
| P5 | 前端按功能拆分，路由组外壳，i18n 分模块 | M | 中 |
| P6 | 工具目录、数据目录合并、依赖边界 lint、架构文档定稿 | M | 低 |

---

## 1. 现状诊断

| # | 问题 | 证据 | 影响 |
| --- | --- | --- | --- |
| 1 | `lib/` 平铺无分层 | 56 个文件，抓取、同步、AI 筛选、申请、简历、i18n、运势卡片混在一起 | 找不到代码归属；无法限制谁能依赖谁 |
| 2 | 适配器按“批次”而非“供应商”组织 | `crawler.ts`、`company-crawlers.ts`、`additional-crawlers.ts`、`expanded-crawlers.ts`、`community-crawlers.ts`、`mihoyo-crawler.ts` 共 45 个适配器 | 加一个来源要改：`SourceAdapter` 联合类型、某个批次文件、对应注册表、`normalizeSource` 的 host 分支、`data/*.json` |
| 3 | 适配器反向依赖上层 | 适配器文件里有 10 处直接引用 `sync-control`（取消/延时）和 `screening-context`（筛选规则） | 抓取层依赖同步层和筛选层，形成环；适配器无法单独测试或复用 |
| 4 | 路由处理器里写 SQL | 如 `app/api/jobs/route.ts` 在 handler 内拼 4 条 SQL | 业务规则散落在 18 个路由里；同一查询无法复用、无法单测 |
| 5 | 两套数据库访问 | `db/index.ts` 的 Drizzle `getDb()`（**无任何调用方**）与 `lib/database.ts` 的裸 D1 `getD1()` | 新人不知道该用哪个 |
| 6 | 巨型前端组件 | `app/job-radar.tsx` 54 KB、16 个组件，用 `view` 参数切换 jobs / sources / runs 三个页面 | 改来源页可能破坏职位页；无法按页面拆包 |
| 7 | i18n 单文件 | `lib/ui-language.ts` 42 KB、618 条，以中文原文为 key | 每个功能都改同一个大文件，合并冲突高发 |
| 8 | AI 供应商写死 | `job-classifier.ts` 直接 `fetch("https://api.deepseek.com/...")`；配置在 `deepseek-config.ts` | BACKLOG 的多供应商评估需要先拆接口 |
| 9 | 环境变量分散读取 | `cloudflare:workers` 的 `env` 在 `database`、`deepseek-config`、`local-crawl-client`、`sync-tuning` 各自读取 | 无启动期校验；缺配置时到运行深处才报错 |
| 10 | `scripts/` 是杂物间 | 70 个文件：构建插件、本地进程（抓取服务、调度器）、集成测试、探测/验证/报表、复现工具 | 运行时进程被当成脚本；无法分辨哪些是产品代码 |
| 11 | 本地抓取进程按路径字符串加载 TS | `scripts/local-crawler.mjs` 用 `loadLocalTypeScript('lib/crawl-execution.ts')` 等，并从 `drizzle/0011_*.sql` 读表结构 | 移动文件后**类型检查不报错、运行时才崩**；是重构的最大隐患 |
| 12 | 自制 TS 加载器 | `scripts/load-local-typescript.mjs` 用 `new Function` 执行转译代码，测试与脚本都依赖它 | 非标准；不支持 source map 和 ESM 语义 |
| 13 | 测试分散、清单手写 | 单测在 `tests/`，集成测试在 `scripts/test-*.mjs`；`test:adapters` 手写 13 个文件名 | 新测试容易漏跑；没有 `typecheck`，没有 CI |
| 14 | 数据注册表重叠 | `data/` 6 个 JSON：`source-registry`、`company-adapters`、`company-countries`、`expanded-adapter-targets`、`requested-adapters`、`screening-source-targets` | 同一家公司的信息分散在多处，按批次命名 |
| 15 | 死代码与模板残留 | 61 个 shadcn 组件中只用了 2 个（`button`、`chart`）；`examples/d1`；Planner 9 张表仍在 schema；`app/chatgpt-auth.ts` 无调用方；`package.json` 名为 `site-creator-vinext-starter` | 噪音大，误导阅读 |
| 16 | 迁移靠手抄命令 | `LOCAL_DEPLOY.md` 列 14 条 `wrangler d1 execute` | 新迁移需要改文档；已有库无法知道执行到哪一条 |
| 17 | 文档职责混杂 | README 同时是系统设计、API 参考、运维手册；`docs/` 里设计文档与一次性审计报告混放 | 找不到权威说明 |

另外：远端已有 `chore/organize-repository` 分支（1 个提交，未合并），做了文档拆分（`API.md`、`ARCHITECTURE.md`、`SOURCES.md`）和把 `scripts/test-*.mjs` 移到 `tests/integration/`。方向与本计划一致，见 P0 第 1 步。

---

## 2. 目标架构

### 2.1 设计原则

1. **模块化单体**。一个包、一个 Worker 部署单元。现在只有一个人维护、一个部署目标，拆 monorepo（npm workspaces）会让 vinext + Cloudflare 插件 + 本地进程的配置成倍复杂，收益却可以用 lint 边界拿到九成。等出现第二个独立部署物时再拆（见 §7）。
2. **按功能分模块，模块内再分层**。`domain`（纯类型与纯函数，无 IO）→ `server`（repository 读写数据库、service 编排业务）→ `ui`（React 组件）。
3. **路由层只做胶水**。`src/app/**/route.ts`：解析与校验输入（已有 zod 依赖）→ 调用模块 service → 把结果和错误映射成 HTTP。`page.tsx` 只渲染模块提供的页面组件。
4. **依赖单向**。上层依赖下层；模块之间只能 import 对方的公开入口；抓取层不得依赖同步层和筛选层，所需信息通过参数传入。
5. **运行时边界显式**。只有 `src/platform/**` 和 `src/entrypoints/**` 可以 import `cloudflare:workers` 或 `node:*` 专属 API。其余代码必须能同时在 Worker、本地 Node 抓取进程和测试中加载。
6. **重构不改行为**。API 路径、响应结构、表结构、环境变量名、`sources.adapter` 列中存储的适配器 ID 全部保持不变。纯移动的提交与修改内容的提交分开，评审用 `git diff -M` 确认移动无改动。

### 2.2 目标目录

```text
job-radar/
├── src/
│   ├── app/                              # 路由层（Next App Router 约定），不放业务逻辑
│   │   ├── layout.tsx                    # 根布局：<html>、字体、全局样式
│   │   ├── globals.css
│   │   ├── (dashboard)/                  # 路由组：共享侧边目录外壳
│   │   │   ├── layout.tsx                # AppShell + LanguageProvider
│   │   │   ├── nav.ts                    # 导航配置数组；新页面在此加一项
│   │   │   ├── page.tsx                  # → modules/jobs/ui/jobs-page
│   │   │   ├── applications/page.tsx     # → modules/applications/ui
│   │   │   ├── resumes/page.tsx          # → modules/resumes/ui
│   │   │   ├── sources/page.tsx          # → modules/sources/ui
│   │   │   ├── runs/page.tsx             # → modules/sync/ui
│   │   │   └── today/page.tsx            # 旧地址重定向
│   │   ├── api/**/route.ts               # 薄处理器（路径与现在完全一致）
│   │   └── mcp/route.ts
│   │
│   ├── modules/
│   │   ├── jobs/                         # 正式职位：查询、存储、去重、保留期、首页卡片
│   │   ├── sources/                      # 招聘来源 CRUD、来源目录（catalog）、验证
│   │   ├── crawling/                     # 抓取引擎 + 适配器插件
│   │   │   ├── engine/                   # http、时间窗口、选取策略、发布台账、详情缓存、限流
│   │   │   └── adapters/
│   │   │       ├── types.ts              # Adapter 接口、CrawlContext
│   │   │       ├── registry.ts           # 唯一注册表；AdapterId 由此推导
│   │   │       ├── ats/                  # greenhouse.ts lever.ts ashby.ts workday.ts workable.ts
│   │   │       │                         # smartrecruiters.ts eightfold.ts oracle.ts jibe.ts phenom.ts
│   │   │       │                         # avature.ts pinpoint.ts paycor.ts comeet.ts gem.ts
│   │   │       │                         # moka.ts beisen.ts beisen-pb.ts feishu.ts ...
│   │   │       ├── company/              # amazon.ts google.ts apple.ts meta.ts tiktok.ts tencent.ts
│   │   │       │                         # alibaba.ts baidu.ts huawei.ts mihoyo.ts ...
│   │   │       ├── community/            # github-jobs.ts（Simplify / GitHub 列表）
│   │   │       └── generic/              # jsonld.ts、auto（通用网页）
│   │   ├── sync/                         # 同步编排、运行锁、进度、取消、历史
│   │   ├── screening/                    # 粗筛规则、AI 分类、候选队列、额度与费用、设置
│   │   │   ├── rules/                    # shortlist、sponsorship、tech-aliases、默认规则
│   │   │   ├── llm/                      # provider.ts（接口）、deepseek.ts（实现）
│   │   │   └── budget/                   # 每日额度、费用估算、用量记录
│   │   ├── applications/                 # 申请记录、时间线、简历快照、analytics/
│   │   └── resumes/                      # 简历库、PDF 存储
│   │
│   │   # 每个模块内部统一结构：
│   │   #   domain/    纯类型与纯函数（无 IO、无运行时专属 import）
│   │   #   server/    *-repository.ts（SQL 只出现在这里）、*-service.ts
│   │   #   ui/        客户端组件与页面组件
│   │   #   i18n.ts    本模块的中英文词条
│   │   #   index.ts   服务端公开 API（其他模块和路由只能从这里 import）
│   │
│   ├── platform/                         # 运行时与外部系统适配；唯一可 import cloudflare:workers 的地方
│   │   ├── config.ts                     # 统一读取并用 zod 校验所有环境变量
│   │   ├── cloudflare/                   # D1、R2 绑定访问
│   │   ├── local-crawler/                # Worker → 本地 Node 抓取进程的客户端
│   │   └── sites/                        # 托管平台脚手架：connectors、身份头（见待决问题 4）
│   │
│   ├── shared/                           # 与业务无关、可被任何层使用
│   │   ├── ui/                           # shadcn 组件（只保留在用的）、AppShell、分页控件
│   │   ├── i18n/                         # LanguageProvider、translate、合并各模块词条
│   │   └── lib/                          # utils、deadline、cancellation（取消与延时原语）
│   │
│   └── entrypoints/                      # 三个进程的入口，部署拓扑一目了然
│       ├── worker.ts                     # Cloudflare Worker（原 worker/index.ts）
│       ├── local-crawler.ts              # 本地 Node 抓取服务（原 scripts/local-crawler.mjs）
│       └── scheduler.ts                  # 每小时触发同步（原 scripts/local-scheduler.mjs）
│
├── db/
│   ├── schema.ts                         # Drizzle 表定义（跨模块共享）
│   └── migrations/                       # 原 drizzle/，含 meta/
├── tests/
│   ├── integration/                      # 需要本地网站运行的端到端脚本（原 scripts/test-*.mjs）
│   ├── smoke/                            # P0 新增：启动后检查关键页面与接口
│   └── fixtures/                         # 跨模块共享的测试数据
│                                         # 模块单测与源码同目录：*.test.ts
├── tools/
│   ├── build/                            # vinext / Sites 构建插件、安装与环境脚本
│   ├── dev/                              # start-local 等本地开发启动脚本
│   ├── db/                               # migrate.mjs（P1 新增）
│   ├── sources/                          # 来源探测、验证、报表、导入（probe/verify/report/inspect）
│   │   └── targets/                      # 各批次验证目标清单
│   └── repro/                            # 并发与死锁复现工具
├── docs/
│   ├── architecture.md                   # 系统设计、模块图、依赖规则（P6 定稿）
│   ├── api.md  sources.md  operations.md # API 参考、来源与适配器指南、本地部署与运维
│   ├── adr/                              # 架构决策记录
│   ├── design/                           # 现有设计文档（*_DESIGN.md、SCREENING_SETTINGS.md）
│   └── reports/                          # 一次性审计与适配报告（EXPANDED/REQUESTED/UNDATED_AUDIT）
├── public/  vendor/
└── .github/workflows/ci.yml
```

### 2.3 模块职责与依赖方向

| 模块 | 负责 | 可以依赖 |
| --- | --- | --- |
| `crawling` | 从外部网站取得 `JobRecord[]`；发布日期窗口、无日期职位选取、详情缓存、限流 | `shared`、`jobs/domain`（类型） |
| `sources` | 来源增删改查、URL → 适配器解析、来源目录、验证 | `crawling`、`shared`、`platform` |
| `screening` | 粗筛、AI 分类与引文校验、候选队列、额度、费用、设置 | `jobs/domain`、`shared`、`platform` |
| `jobs` | 正式职位存储、去重键、保留期、查询与分页 | `shared`、`platform` |
| `sync` | 编排一次同步：锁 → 逐来源抓取 → 筛选 → 入库 → 进度与历史 | `crawling`、`sources`、`screening`、`jobs`、`platform` |
| `applications` | 申请记录、状态时间线、职位与简历快照、申请分析 | `jobs`、`resumes`、`shared`、`platform` |
| `resumes` | 简历库、PDF 上传与范围读取 | `shared`、`platform` |

```text
entrypoints ─▶ app ─▶ modules/*/index.ts | modules/*/ui
                        │
                        ▼
      sync ─▶ sources ─▶ crawling        applications ─▶ resumes
        │                   │                  │
        ├─▶ screening ──────┼──────────────────┤
        └─▶ jobs ◀──────────┘ (仅 domain 类型) ◀┘
                        │
                        ▼
                platform ─▶ shared
```

禁止：任何模块 import 另一模块的 `server/`、`domain/`、`ui/` 内部文件（类型除外，可从对方 `index.ts` 再导出）；`crawling` import `sync` 或 `screening`；`domain/`、`shared/` import `cloudflare:workers` 或 `node:*`；`ui/` import `server/`。

### 2.4 三个扩展点

#### 招聘来源适配器

```ts
// src/modules/crawling/adapters/types.ts
export type CrawlContext = {
  signal: AbortSignal;                  // 取代直接调用 sync-control 的取消检查
  delay(ms: number): Promise<void>;     // 取代 syncDelay
  window: CrawlWindow;                  // 纽约当天窗口
  rules: ScreeningRules;                // 取代直接读取 screening-context
  http: CrawlHttp;                      // fetchSource / fetchJson，含限流与超时
  ledger: PostingLedger;                // 无日期职位台账
};

export interface Adapter {
  id: string;                           // 必须与 sources.adapter 列里已存的值完全一致
  match?(url: URL): boolean;            // 自动识别；取代 normalizeSource 里的 if/else 链
  normalize?(url: URL): string;         // 页面 URL → API 地址
  crawl(source: SourceRecord, ctx: CrawlContext): Promise<CrawlBatch>;
}
export const defineAdapter = <T extends Adapter>(adapter: T) => adapter;
```

```ts
// src/modules/crawling/adapters/registry.ts
export const adapters = [greenhouse, lever, ashby, workday, /* ... 共 45 个 */] as const;
export type AdapterId = (typeof adapters)[number]["id"] | "auto";   // 不再手写联合类型
export function resolveAdapter(url: URL, requested: AdapterId = "auto"): Adapter { /* 按数组顺序 match */ }
```

适配器内部可以继续使用 engine 里的 `selectPostingRows`、`mapDetails` 等工具；变化只在入参：所需的上下文从 `ctx` 拿，而不是从同步层和筛选层的全局状态读。P3 期间 engine 内部仍可保留现有的 AsyncLocalStorage 实现，只在调用适配器的地方组装 `ctx`，以控制改动面。

#### LLM 供应商

```ts
// src/modules/screening/llm/provider.ts
export interface LlmProvider {
  id: string;                           // "deepseek" | "hunyuan" | "openrouter" ...
  model: string;
  complete(req: { system: string; user: string; json: true; signal: AbortSignal })
    : Promise<{ text: string; usage: { inputTokens: number; outputTokens: number; cachedTokens?: number } }>;
}
```

`classifier` 只依赖接口；`deepseek.ts` 包装现有 `fetch` 逻辑与重试。用量与缓存键按 `provider + model + 规则版本` 区分。本次重构只抽接口、默认仍是 DeepSeek，不新增供应商。

#### 功能模块

新功能按 `domain / server / ui / i18n.ts / index.ts` 建目录，加路由文件和 `nav.ts` 一项，需要表时在 `db/schema.ts` 加表并生成迁移。不修改其他模块（见 §6）。

---

## 3. 分阶段执行

通用规则：

- 每个阶段从最新 `main` 拉分支（`refactor/p0-safety-net`、`refactor/p1-cleanup` …），完成后发 PR，合并后再开始下一阶段。
- 文件移动一律 `git mv`。同一阶段内“纯移动 + 修 import”的提交与“修改逻辑”的提交分开。
- P3–P5 期间暂停新功能开发；必须插入的修复直接在 `main` 上做，阶段分支随后 rebase。
- 每个阶段的通用验收：`npm run lint`、`npm run typecheck`、`npm test`、`npm run build` 通过，`npm run smoke` 与 P0 基线一致。

### P0 安全网（不移动任何文件）

1. **处理 `chore/organize-repository`**：建议先评审后合并到 `main`（它只拆文档、移动诊断脚本与集成测试，与本计划方向一致），避免两个分支同时移动 `scripts/`。如果不合并就关闭，它的内容在 P1 / P6 中重做。
2. **备份本地数据**：停服务后完整复制 `.wrangler/state/`（D1 + R2 + 抓取详情缓存）。
3. **补齐质量命令**：
   - `typecheck`: `tsc --noEmit`。若当前有报错，记录数量作为基线，本阶段不修，后续阶段不得增加。
   - `test`: 用 glob 运行全部单测，替代手写清单的 `test:adapters`（保留旧命令名作为别名）。
4. **冒烟测试 `tests/smoke/`**：启动本地服务后请求 `/`、`/applications`、`/resumes`、`/sources`、`/runs`（HTTP 200），以及 `/api/health`、`/api/jobs`、`/api/sources`、`/api/sync/runs`、`/api/ai/status`、`/api/applications`、`/api/resumes`，把各接口响应的**字段结构**（键名与类型，不含具体值）保存为基线快照。后续每个阶段对比快照。
5. **适配器基线**：记录 `adapters` 当前全部 ID（46 个含 `auto`）到测试，后续断言集合不变；尽量为每类适配器保存一份录制好的响应 fixture，供 P3 离线回归。
6. **技术验证（spike，结果写入 ADR）**：
   - vinext 是否支持 `src/app` 和路由组 `(dashboard)`。不支持时的退路：`app/` 留在根目录，其余照常放进 `src/`。
   - 用 `tsx` 能否在 Node 中直接加载 `lib/crawl-execution.ts` 及其 `@/` 别名依赖，以替换 `loadLocalTypeScript`。
7. **CI**：`.github/workflows/ci.yml` 在 PR 上跑 lint、typecheck、单测、build（集成测试与冒烟需要本地运行环境，先保留为本地命令）。

验收：CI 绿；冒烟与适配器基线已提交。

### P1 清理与仓库卫生

1. 删除（每项先 `grep` 确认无引用，删后 build + 冒烟）：
   - `db/index.ts`（Drizzle `getDb`，无调用方）
   - `examples/`
   - 59 个未使用的 `components/ui/*` 与只被它们使用的 `hooks/use-mobile.ts`（需要时可再用 shadcn CLI 添加）
   - `app/chatgpt-auth.ts`（无调用方；若待决问题 4 决定保留托管平台，则移到 `platform/sites/`）
2. `package.json` 的 `name` 改为 `job-radar`。
3. **迁移脚本化**：新增 `tools/db/migrate.mjs` 与 `npm run db:migrate`，用一张记录表追踪已执行的迁移文件。对已有本地库提供一次性 `--baseline` 参数：把当前已执行的 0000–0013 记为已完成。`LOCAL_DEPLOY.md` 的 14 条手抄命令替换为一条。先在备份副本上演练。
4. **文档归位**：README 精简为“是什么 + 快速开始 + 文档索引”。原内容按主题拆到 `docs/architecture.md`、`docs/api.md`、`docs/sources.md`、`docs/operations.md`（若已合并 organize 分支则在其基础上调整）。现有设计文档移入 `docs/design/`，批次审计报告移入 `docs/reports/`。新增 `docs/adr/0001-modular-monolith.md`。
5. **Planner 遗留表**：按待决问题 2 的结论处理，单独一个 PR，执行前再备份一次。

验收：通用验收 + `npm run db:migrate` 在空库与备份库上都能正确执行。

### P2 建立骨架

本阶段只移动与改 import，不改逻辑。

1. 建立 `src/`。`app/` → `src/app/`，`components/ui` → `src/shared/ui/`，`lib/utils.ts` → `src/shared/lib/`，`lib/ui-language.ts` 与 `app/language-provider.tsx` → `src/shared/i18n/`，`lib/deadline.ts` → `src/shared/lib/`。
2. 新建 `src/shared/lib/cancellation.ts`，把 `sync-control.ts` 中适配器用到的通用原语（`throwIfCancelled`、`delay`、`withSignal`）移入；`sync-control.ts` 保留同步特有部分并从这里 re-export，保证调用方暂时不变。
3. 新建 `src/platform/`：
   - `config.ts`：集中读取并用 zod 校验 `DEEPSEEK_API_KEY` / `deepseekapi`、`DEEPSEEK_MODEL`、`JOB_RADAR_CRAWLER_PORT`、`JOB_RADAR_CRAWLER_KEY`、同步调优参数等；校验规则与现有代码一致（例如模型名正则）。
   - `cloudflare/bindings.ts`：原 `lib/database.ts`。
   - `local-crawler/client.ts`：原 `lib/local-crawl-client.ts`。
   - `sites/`：`lib/connector-*`、`lib/connectors.ts`、`components/connector-error.tsx`。
4. 进程入口：`worker/index.ts` → `src/entrypoints/worker.ts`；`scripts/local-crawler.mjs` → `src/entrypoints/local-crawler.ts`；`scripts/local-scheduler.mjs` → `src/entrypoints/scheduler.ts`；`start-local.mjs`、`local-crawler-supervisor.mjs` → `tools/dev/`。
5. **替换自制 TS 加载器**：新增 `tsx` 开发依赖。本地抓取服务、测试、工具脚本改为普通 `import` 语句，经 `tsx` 运行（`node --import tsx`）。删除 `scripts/load-local-typescript.mjs`。本地抓取服务不再从 `drizzle/0011_*.sql` 读表结构，改为在 `platform/` 内定义自己的建表语句。
6. 更新配置：`tsconfig.json` 的 `@/*` 指向 `./src/*`；`components.json`、`drizzle.config.ts`（schema 与 `out: ./db/migrations`）、`vite.config.ts`（`main` 指向新 worker 入口）、`eslint.config.mjs`。`drizzle/` → `db/migrations/`。
7. 构建插件与平台脚本（`sites-vite-plugin`、`connector-preview`、`sites-env`、`tool-environment`、`execution-profile`、`install-*`、`run-framework`、`build-verified`、`check-local-secrets`）→ `tools/build/`。

验收：通用验收 + `npm start` 后本地抓取进程能启动并完成一次 `POST /api/sync`（**必须实测**，这是唯一能发现路径字符串加载问题的方式）+ `npm run scheduler` 能触发同步。

### P3 抓取适配器插件化

1. 新建 `src/modules/crawling/engine/`：`crawler-http`、`crawl-window`、`crawl-policy`、`crawl-execution`、`crawl-performance`、`detail-cache`、`list-pages`、`career-session`、`posting-ledger`、`workday-rate-limit` 移入并去掉 `crawl-` 前缀。
2. 新建 `adapters/types.ts`（`Adapter`、`CrawlContext`、`defineAdapter`）和 `adapters/registry.ts`。
3. **逐个拆分**适配器到 `ats/`、`company/`、`community/`、`generic/` 下各自的文件，每拆一批跑一次对应测试：
   - `crawler.ts` → greenhouse、lever、ashby、workday、workable、jsonld、auto
   - `company-crawlers.ts` → amazon、google、jibe、tencent、eightfold、oracle、smartrecruiters、apple、paycor、comeet
   - `additional-crawlers.ts` → feishu、salesforce、dify、xiaomi、beisen、kuaishou、meituan、gem、alibaba、netease、xiaohongshu、jdcom、tiktok、meta、moka、baidu、antgroup
   - `expanded-crawlers.ts` → pinpoint、eightfold_legacy、avature、phenom、beisen_pb、shlab、kuaishou_campus、huawei、luchentech、boss_campus
   - `community-crawlers.ts` → github_jobs；`mihoyo-crawler.ts` → mihoyo
4. `normalizeSource` 的 host 判断分散到各适配器的 `match`/`normalize`，`registry.resolveAdapter` 按原有顺序遍历（顺序决定优先级，必须与现有 if/else 链一致，例如 mihoyo 先于其他判断）。
5. 适配器里对 `sync-control`、`screening-context` 的 10 处直接引用改为读 `ctx`。
6. `SourceAdapter` 联合类型改为从注册表推导的 `AdapterId`。`companyProfile` 移到 `sources/`。
7. 原 `tests/*-adapters.test.mjs` 按适配器拆成同目录的 `*.test.ts`，使用 P0 录制的 fixture。
8. 新增 `docs/sources.md` 中的《如何新增一个来源》。

验收：通用验收 + 适配器 ID 集合测试通过 + fixture 回归全绿 + 本地 `verify:*` 系列结果与 P0 记录一致（网络相关，差异需逐条解释）+ 完整同步一次，`/api/sync/runs` 中各来源成功/失败情况与重构前相当。

### P4 后端业务模块化

按耦合从低到高的顺序，一次一个模块，每个模块单独提交：`resumes` → `applications` → `jobs` → `sources` → `screening` → `sync`。

每个模块做三件事：

1. 把对应 `lib/*` 文件移入 `domain/` 与 `server/`（对照 §4）。
2. **SQL 下沉**：路由处理器里的 SQL 移到 `server/*-repository.ts`，业务编排移到 `*-service.ts`；路由只保留输入校验（zod）、调用 service、错误到 HTTP 状态码的映射。新增统一的 `AppError`（含 `code` 与 HTTP 状态），替代各路由里分散的 `try/catch`。SQL 语句原样搬迁，不改写成 Drizzle 查询构建器（见 §7）。
3. 写 `index.ts` 公开 API，路由与其他模块只从这里 import。

模块特别事项：

- **screening**：抽出 `llm/provider.ts` 接口与 `llm/deepseek.ts` 实现；`classifier` 只依赖接口；`ai_usage` 写入时带上供应商标识（若需加列，单独迁移）。
- **sync**：`sync.ts`（27 KB）拆为 `orchestrator`（主流程）、`run-lock`、`source-runner`（单个来源的抓取 + 入库）、`review-phase`（候选审核）。“本地 Node 抓取进程 / Worker 内抓取”的分支改为依赖一个 `Crawler` 接口，`platform/local-crawler` 与 `crawling` 各提供一个实现。
- **jobs**：`daily-fortune` 归入 `jobs/ui/widgets/`。

验收：通用验收 + 全部 `tests/integration/*`（需本地运行）通过 + 冒烟快照一致。

### P5 前端按功能拆分

1. 新建 `src/app/(dashboard)/layout.tsx`，承载侧边/顶部目录（原 `Directory` 组件）与 `LanguageProvider`；导航项改由 `nav.ts` 数组驱动。
2. 拆 `app/job-radar.tsx`：
   - `jobs/ui/`：`JobsPage`、`JobCard`、`JobDetail`、`FreshnessBadge`、`Tag`、`Metric`、`EmptyState`、`LoadingCards`
   - `sources/ui/`：`SourcesPage`、`SourceManager`
   - `sync/ui/`：`SyncProgressPanel`、`HistoryPanel`、`RunsPage`、`workdayCooldownText`
   - `shared/ui/`：`PaginationControls`、`AppShell`
3. 去掉 `view` 参数切换，每个 `page.tsx` 直接渲染对应模块的页面组件。
4. 其余页面组件归位：`ai-*`、`screening-settings` → `screening/ui/`；`application-*` 与 `application-analytics/` → `applications/ui/`；`resume-manager` → `resumes/ui/`；`components/job-classification.tsx` → `screening/ui/`。
5. **i18n 分模块**：618 条词条按使用位置拆到各模块的 `i18n.ts`，`shared/i18n` 负责合并。key 保持现有中文原文不变，翻译内容逐字不变；新增检查脚本确保拆分前后词条集合完全相同。

验收：通用验收 + `test:navigation`、`test:language` 等集成测试通过 + 5 个页面在中/英文、桌面/窄屏下人工检查一遍。

### P6 工具、数据目录与护栏

1. `scripts/` 剩余文件归入 `tools/sources/`（probe-*、inspect-*、verify-*、report-*、audit-*、import-and-verify-registry、update-expanded-registry、capture-career-network、download-career-assets、cdp-browser、review-existing-jobs）与 `tools/repro/`。集成测试归入 `tests/integration/`。`package.json` 中的命令路径同步更新，命令名不变。
2. **合并数据注册表**：`source-registry.json`、`company-adapters.json`、`company-countries.json` 合并为 `src/modules/sources/catalog/catalog.json`，用 zod schema 校验（公司、国家、适配器、入口 URL、账号参数、状态）。新增测试断言：合并后的目录对每家公司的查询结果与合并前三份文件一致。批次验证清单（`expanded-adapter-targets`、`requested-adapters`、`screening-source-targets`）移到 `tools/sources/targets/`。
3. **依赖边界 lint**：在 `eslint.config.mjs` 中用 `no-restricted-imports`（或引入 `eslint-plugin-boundaries`）实现 §2.3 的禁止规则，CI 中强制。
4. 文档定稿：`docs/architecture.md`（模块图与依赖规则）、`docs/adr/0002-adapter-plugins.md`、`0003-llm-provider.md`、根目录 `CONTRIBUTING.md`（§6 的三份清单）。

验收：通用验收 + 故意写一条越界 import，确认 lint 报错。

---

## 4. 文件迁移对照表

模块内路径省略 `src/modules/` 前缀。P3 拆分的适配器见 P3 第 3 步，此处不重复。

| 现位置 | 新位置 | 阶段 |
| --- | --- | --- |
| `lib/additional-crawlers.ts`、`company-crawlers.ts`、`expanded-crawlers.ts`、`community-crawlers.ts`、`mihoyo-crawler.ts`、`crawler.ts` | `crawling/adapters/{ats,company,community,generic}/*.ts` + `registry.ts` | P3 |
| `lib/crawler-http.ts`、`crawl-window.ts`、`crawl-policy.ts`、`crawl-execution.ts`、`crawl-performance.ts`、`detail-cache.ts`、`list-pages.ts`、`career-session.ts`、`posting-ledger.ts`、`workday-rate-limit.ts` | `crawling/engine/` | P3 |
| `lib/job-types.ts` | 按类型拆分：`JobRecord` → `jobs/domain`，`SourceRecord` → `sources/domain`，`CrawlBatch` → `crawling/adapters/types`，`SyncSummary` → `sync/domain` | P3/P4 |
| `lib/job-storage.ts`、`job-query.ts` | `jobs/server/job-repository.ts`、`jobs/server/job-query.ts` | P4 |
| `lib/daily-fortune.ts`、`app/daily-fortune-card.tsx` | `jobs/ui/widgets/` | P4/P5 |
| `lib/sync.ts`、`sync-lifecycle.ts`、`sync-tuning.ts`、`sync-control.ts`（同步特有部分） | `sync/server/` | P4 |
| `lib/job-classifier.ts` | `screening/server/classifier.ts` + `screening/llm/deepseek.ts` | P4 |
| `lib/job-candidates.ts`、`job-review.ts` | `screening/server/candidate-queue.ts`、`review.ts` | P4 |
| `lib/local-shortlist.ts`、`sponsorship.ts`、`tech-aliases.ts`、`screening-defaults.ts`、`screening-context.ts` | `screening/rules/` | P4 |
| `lib/ai-budget.ts`、`ai-cost.ts` | `screening/budget/` | P4 |
| `lib/ai-settings.ts`、`screening-settings.ts`、`classification-types.ts` | `screening/server/`、`screening/domain/` | P4 |
| `lib/deepseek-config.ts` | `platform/config.ts` + `screening/llm/deepseek.ts` | P2/P4 |
| `lib/applications.ts`、`application-types.ts`、`application-resume.ts` | `applications/{server,domain}/` | P4 |
| `lib/application-analytics.ts`、`application-analytics-view.ts` | `applications/analytics/` | P4 |
| `lib/resumes.ts`、`resume-types.ts`、`resume-pdf.ts` | `resumes/{server,domain}/` | P4 |
| `lib/database.ts` | `platform/cloudflare/bindings.ts` | P2 |
| `lib/local-crawl-client.ts` | `platform/local-crawler/client.ts` | P2 |
| `lib/connector-*`、`lib/connectors.ts`、`components/connector-error.tsx`、`app/chatgpt-auth.ts` | `platform/sites/`（或删除，见待决问题 4） | P1/P2 |
| `lib/ui-language.ts`、`app/language-provider.tsx` | `shared/i18n/`（P5 再拆到各模块 `i18n.ts`） | P2/P5 |
| `lib/utils.ts`、`lib/deadline.ts` | `shared/lib/` | P2 |
| `components/ui/{button,chart}.tsx` | `shared/ui/`（其余 59 个删除） | P1/P2 |
| `app/job-radar.tsx` | 拆到 `jobs/ui`、`sources/ui`、`sync/ui`、`shared/ui`、`(dashboard)/layout.tsx` | P5 |
| `app/ai-budget-settings.tsx`、`ai-filter-panel.tsx`、`screening-settings.tsx`、`components/job-classification.tsx` | `screening/ui/` | P5 |
| `app/application-*.tsx`、`app/application-analytics/` | `applications/ui/` | P5 |
| `app/resume-manager.tsx` | `resumes/ui/` | P5 |
| `app/*/page.tsx`、`app/api/**`、`app/mcp/` | `src/app/(dashboard)/*/page.tsx`、`src/app/api/**`、`src/app/mcp/` | P2/P5 |
| `worker/index.ts` | `src/entrypoints/worker.ts` | P2 |
| `scripts/local-crawler.mjs`、`local-scheduler.mjs` | `src/entrypoints/local-crawler.ts`、`scheduler.ts` | P2 |
| `scripts/start-local.mjs`、`local-crawler-supervisor.mjs` | `tools/dev/` | P2 |
| `scripts/vite/`、`connector-preview/`、`sites-env.*`、`tool-environment.mjs`、`execution-profile.mjs`、`install-*`、`npm-install.mjs`、`pnpm-install.mjs`、`run-framework.mjs`、`build-verified.sh`、`check-local-secrets.mjs` | `tools/build/` | P2 |
| `scripts/load-local-typescript.mjs` | 删除（由 `tsx` 取代） | P2 |
| `scripts/test-*.mjs` | `tests/integration/` | P0（organize 分支）或 P6 |
| `scripts/{probe,inspect,verify,report,audit}-*.mjs` 等来源工具 | `tools/sources/` | P6 |
| `scripts/repro/` | `tools/repro/` | P6 |
| `db/schema.ts`、`drizzle/` | `db/schema.ts`、`db/migrations/` | P2 |
| `db/index.ts`、`examples/`、`hooks/use-mobile.ts` | 删除 | P1 |
| `data/source-registry.json`、`company-adapters.json`、`company-countries.json` | `sources/catalog/catalog.json` | P6 |
| `data/expanded-adapter-targets.json`、`requested-adapters.json`、`screening-source-targets.json` | `tools/sources/targets/` | P6 |
| `docs/*_DESIGN.md`、`SCREENING_SETTINGS.md` | `docs/design/` | P1 |
| `docs/EXPANDED_ADAPTERS.md`、`REQUESTED_ADAPTERS.md`、`UNDATED_ADAPTER_AUDIT.md` | `docs/reports/` | P1 |
| `LOCAL_DEPLOY.md` | `docs/operations.md` | P1 |

---

## 5. 风险与应对

| 风险 | 应对 |
| --- | --- |
| 本地抓取进程按路径字符串加载 TS，移动后只在运行时崩溃 | P2 先把它改成普通 `import` + `tsx`；P2 验收必须实际跑一次完整同步 |
| `sources.adapter` 列存着适配器 ID，改名会让已有来源失效 | P0 起用测试锁定 ID 集合；文件名可以用连字符，`id` 字段保持原值（如 `beisen_pb`） |
| 自动识别顺序改变导致 URL 被分到别的适配器 | 注册表顺序与原 if/else 链一致；P0 用现有来源 URL 生成“URL → 适配器”快照，P3 后对比 |
| vinext 不支持 `src/app` 或路由组 | P0 技术验证；退路是 `app/` 留在根目录 |
| 服务端代码被客户端组件间接 import，打包失败或泄露密钥读取逻辑 | `index.ts` 只供服务端，`ui/` 单独入口；lint 禁止 `ui/` import `server/` 与 `platform/` |
| 迁移工具误判已执行的迁移，重复执行 | 先备份；`--baseline` 一次性标记；先在备份副本上演练 |
| 重构周期内功能开发产生冲突 | 每阶段分支短、合并快；P3–P5 期间暂停新功能 |
| 适配器在线验证受网络、限流影响，结果不稳定 | 以离线 fixture 回归为准；在线验证仅供参考，差异逐条解释 |
| 拆 i18n 时漏掉或改动词条 | 用脚本对比拆分前后的 key 与译文集合 |
| 移动过程中混入逻辑修改，评审难以发现 | 纯移动提交与修改提交分开；评审时用 `git diff -M --stat` 确认纯移动提交的内容相似度为 100% |

回滚：每个阶段是一个 PR，直接 revert。只有 P1 的迁移工具和 Planner 表处理涉及本地数据库，均要求事先备份 `.wrangler/state/`。

---

## 6. 重构后如何加功能

**新增一个招聘来源适配器**

1. 新建 `src/modules/crawling/adapters/<ats|company>/<name>.ts`，用 `defineAdapter` 实现 `id`、`match`、`crawl`。
2. 在 `registry.ts` 的数组里加一行（注意识别优先级）。
3. 同目录加 `<name>.test.ts` 和录制的响应 fixture。
4. 在 `sources/catalog/catalog.json` 加公司条目。
5. 本地运行来源验证命令确认可用。

不需要改：联合类型、URL 识别分支、同步流程、路由、UI。

**新增一个 LLM 供应商**

1. 在 `src/modules/screening/llm/` 实现 `LlmProvider`。
2. 在 `platform/config.ts` 增加对应环境变量的校验。
3. 在供应商选择处注册。用量和缓存会自动按供应商区分。

**新增一个功能模块**（例如面试准备）

1. 建 `src/modules/interviews/{domain,server,ui}/`、`i18n.ts`、`index.ts`。
2. 建 `src/app/(dashboard)/interviews/page.tsx` 与 `src/app/api/interviews/route.ts`。
3. 在 `nav.ts` 加一项导航。
4. 需要表时在 `db/schema.ts` 加表，`npm run db:generate` 生成迁移，`npm run db:migrate` 执行。

不需要改：其他模块、全局 i18n 文件、巨型页面组件。

---

## 7. 不在本次范围（后续可做）

- **运行时横向扩展**：用 Cloudflare Cron Triggers 取代本地调度器，用 Queues 把一次同步拆成按来源并行的任务。P4 引入的 `Crawler` 接口与 `sync/source-runner` 是为此预留的切口。
- **拆分为多个包**：当抓取服务需要独立部署到其他环境时，再把 `crawling` 拆成 `packages/crawling`，届时只需把 lint 边界变成包边界。
- **SQL 迁移到 Drizzle 查询构建器**：P4 之后 SQL 都集中在 repository，可以逐个替换，并获得类型推导。
- **API 版本化与 OpenAPI**：路由已用 zod 校验后，可以由 schema 生成文档。
- **i18n 改用语义 key**：目前以中文原文为 key，拆分后可按模块逐步替换。
- **后端错误信息国际化**：现在后端直接返回中文错误信息，`AppError.code` 引入后可交给前端翻译。

---

## 8. 待决问题

| # | 问题 | 建议 |
| --- | --- | --- |
| 1 | `chore/organize-repository` 先合并还是关闭？ | 评审后先合并，再开始 P1 |
| 2 | Planner 已从功能中移除，但 9 张 `planner_*` 表仍在 schema 中，本地库里可能还有数据。删表还是保留？ | 先导出数据备份，再用新迁移删表；如果想保留数据以后再用，就只从 `db/schema.ts` 移除定义、暂不删表 |
| 3 | 是否接受 `src/` 布局？ | 接受；以 P0 技术验证结果为准 |
| 4 | 是否仍打算部署到 Sites 托管平台（`.openai/hosting.json`、connectors、`sites-vite-plugin`、`oai-authenticated-*` 身份头）？ | 若只在本地运行，可在 P1 移除整套脚手架，构建配置能大幅简化；若仍要部署，按本计划隔离到 `platform/sites/` 与 `tools/build/` |
| 5 | 测试框架：继续 `node:test` + `tsx`，还是换 Vitest？ | 继续 `node:test` + `tsx`，改动最小；Vitest 可在 P6 之后再评估 |

### 决定（2026-12-07）

1. `chore/organize-repository` 已合并进本分支，再开始 P1。
2. Planner 全部删除，包括 9 张表（新迁移 `DROP TABLE`）。
3. 采用 `src/` 布局。
4. 目前只在本地运行：Sites 托管脚手架全部删除（`.openai/`、Sites Vite 插件、connector 预览、ChatGPT 登录头、managed-linux 安装/构建分支）。`/mcp` 是产品自身的接口，保留。以后若要重新接入托管平台，从删除前的提交恢复，见 `docs/adr/0002-remove-sites-scaffolding.md`。
5. 测试继续使用 `node:test`，通过 `tsx` 加载 TypeScript。

---

## 9. 执行记录（2026-12-07）

P0–P6 已按顺序完成，每个阶段一个提交（分支 `refactor/architecture-plan`）。最终结构与规则以 [架构说明](architecture.md) 为准；本节记录与计划不同的地方。

### 验证方式

每个阶段都做了以下检查：
- typecheck、单元测试、build；
- 用本地数据副本启动网站，运行 smoke（页面与接口字段结构对比 P0 基线）；
- 一次真实同步，覆盖 greenhouse、lever、ashby、workday、amazon、eightfold、feishu、mihoyo，经由本地抓取进程。

P5 之后在浏览器中运行了全部集成测试，并在重构前的提交（a73948f）上并排运行同一套测试：通过和失败的项目完全一致，失败项在重构前就存在（见架构说明“已知遗留问题”）。

### 与计划的偏差

| 计划 | 实际 | 原因 |
| --- | --- | --- |
| 本地抓取进程依赖 `platform/` 内的 env 读取 | Worker 入口把 env 交给 `platform/cloudflare/env.ts`，除 `wait-until.ts` 外不再 import `cloudflare:workers` | 模块 index 会把 env 读取代码传递引入本地抓取进程（Node），导致启动崩溃；单元测试拦下了这一问题。见 ADR 0003 |
| `platform/local-crawler/` | `modules/sync/server/crawl-client.ts` | 它同时依赖 crawling 和 screening，本质是 sync 调用抓取进程的客户端 |
| `sources/catalog/` | 独立的 `modules/catalog/` | catalog 被 crawling、sources、jobs 共同使用，放在 sources 下会形成 sources ↔ crawling 循环 |
| 合并 3 个数据文件为一个 catalog.json | 移入 `catalog/data/`，由 catalog 统一读取，并新增 `tests/catalog.test.mjs` 校验格式与适配器 ID | 约 11 个来源维护工具按路径读写这些文件（`update-expanded-registry` 会写入），改格式风险高、收益低 |
| jobs 模块负责写入 jobs 表 | 写入（去重、筛选、入库）在 `sync/server/ingest.ts`；jobs 模块只读 | 入库是同步流水线的一步，依赖 screening，放在 jobs 会造成 jobs ↔ screening 循环 |
| screening 不依赖 crawling | screening 依赖 crawling（`JobRecord` 类型与 `engine/filters`） | screening 的输入就是抓取结果；由 screening 设置抓取期过滤条件，crawling 不读筛选设置 |
| 拆分 sync 编排器为 orchestrator / run-lock / source-runner / review-phase | 已拆出 `run-lock.ts`、`retention.ts`；逐来源循环和候选审核仍在 `orchestrator.ts` | 二者共享约 15 个可变状态，并被并发 worker 同时读写，需要先引入显式的 run state 对象，留作后续工作 |
| 单测与源码同目录（`*.test.ts`） | 单测仍在 `tests/`（`node:test` + tsx） | 放在 `src/app` 附近会被当作路由或参与构建，集中放置更简单 |
| 拆 `ai_usage` 增加供应商列 | 未加列，仍按模型名记录 | 目前只有 DeepSeek 一个供应商，等接入第二个供应商时再迁移 |
| lint 全部为 error | 0 error；16 条 React Hooks 警告保留为 warning | 这些在重构前就存在，改写会改变 UI 行为，需要逐个验证 |

### 顺带修复与行为变化

- 添加来源时，如果指定的适配器 ID 不存在，返回 400。以前会存入数据库，抓取时请求该 URL 后静默返回 0 条职位；现在抓取时也会明确报错。
- 修复了 `docs/design/` 中自 P1 起失效的源码链接，以及 `tools/repro/sync.toml` 自 P2 起失效的别名配置。
