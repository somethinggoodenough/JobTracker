# ADR 0003：适配器插件、LLM 供应商接口与运行时边界

- 状态：已采纳（2026-12-07）

## 适配器插件

**背景**：45 个适配器分散在按批次命名的 6 个文件中。新增一个来源要同时改联合类型、批次文件、批次注册表、`normalizeSource` 的 if/else 链和数据文件。适配器还直接读取同步层的取消状态和筛选层的规则。

**决定**：
- 一个适配器一个文件，用 `defineAdapter({ id, match?, canonicalize?, fetchUrl?, resolvesUrl?, crawl(source, ctx) })` 定义。
- `adapters/registry.ts` 是唯一的列表，数组顺序就是 URL 识别优先级。`AdapterId` 由它推导。
- 适配器需要的上下文从参数取得：`ctx.account`、`ctx.fetchUrl`、`ctx.crawlSource`。
- 取消原语放在 `shared/lib/cancellation`。抓取期过滤条件放在 `crawling/engine/filters`，由 screening 设置。

**验证**：`tests/adapter-baseline.test.mjs` 锁定 46 个 ID，以及 234 个目录 URL 的识别结果和 fetch URL。

## LLM 供应商接口

**决定**：`screening/llm/provider.ts` 定义 `LlmProvider`，供应商只负责一次请求和响应规范化。重试、超时、每日额度、校验、缓存和用量记录留在 classifier 中。DeepSeek 是第一个实现，错误文案不变。这为 BACKLOG 中评估混元 Hy4 Flash 预留了接入点。

## 运行时边界

**背景**：`import { env } from "cloudflare:workers"` 分散在多个模块中。任何从模块 index 引入这些文件的代码，都无法在 Node 中加载。本地抓取进程（Node）在重构中途曾因此在启动时崩溃，被单元测试拦下。

**决定**：
- `src/entrypoints/worker.ts` 在每个请求开始时调用 `setWorkerEnv(env)`。
- `platform/cloudflare/bindings.ts` 和 `platform/config.ts` 从 `platform/cloudflare/env.ts` 读取。
- 只有 `platform/cloudflare/wait-until.ts` 引用 `cloudflare:workers`，ESLint 禁止其他文件引用。

**后果**：所有模块都能在 Node 中加载，测试不再需要专门处理 `cloudflare:workers`。另起的 Worker 入口（例如 `tools/repro/sync-worker.ts`）也必须调用 `setWorkerEnv`。
