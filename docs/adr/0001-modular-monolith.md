# ADR 0001：模块化单体与 `src/` 布局

- 状态：已采纳（2026-12-07）
- 相关：[架构重构执行计划](../ARCHITECTURE_REFACTOR_PLAN.md)

## 背景

业务代码平铺在 `lib/`，按“哪一批加入”命名，路由里直接写 SQL，抓取层反向依赖同步与筛选层。项目只有一个部署物（Cloudflare Worker）和两个本地 Node 进程（抓取服务、调度器），由一人维护。

## 决定

采用**模块化单体**：一个 npm 包，代码放在 `src/` 下，按业务功能分为 `src/modules/<feature>/`，平台适配放 `src/platform/`，通用代码放 `src/shared/`，三个进程入口放 `src/entrypoints/`。模块之间的依赖规则由 ESLint 强制（见 `docs/architecture.md`）。

不拆 npm workspaces：vinext + Cloudflare 插件 + 本地进程的多包配置成本高，而 lint 边界已经能拿到主要收益。出现第二个独立部署物时再拆。

## 技术验证（P0）

- vinext 1.0.0-beta.5 按 `app` → `src/app` 的顺序查找 App Router 目录（`node_modules/vinext/dist/build/prerender-paths.js`），支持 `src/app`。
- `node --import tsx` 能直接加载 `lib/crawl-execution.ts` 及其 `@/` 别名和 JSON 依赖，可以替换自制的 `scripts/load-local-typescript.mjs`。tsx 已作为 drizzle-kit 的依赖存在，P2 改为显式开发依赖。

## 后果

- 文件路径大量变化；用 `git mv` 保留历史，纯移动提交与逻辑修改提交分开。
- `@/*` 别名改为指向 `./src/*`。
