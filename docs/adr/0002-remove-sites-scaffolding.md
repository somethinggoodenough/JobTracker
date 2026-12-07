# ADR 0002：移除 Sites 托管脚手架

- 状态：已采纳（2026-12-07）

## 背景

项目由 Sites 模板生成，带有面向托管平台的脚手架：`.openai/hosting.json`、Sites Vite 插件（本地模拟 ChatGPT 登录头 `oai-authenticated-*`、构建时复制托管配置）、connector 预览辅助 Worker 与 `CONNECTORS` 绑定、`app/chatgpt-auth.ts`、managed-linux 安装/构建分支（`install-ci`、`build-verified.sh`、`execution-profile`、`run-framework`）。应用代码没有使用其中任何一项。目前只在本地运行。

## 决定

全部删除。保留并改名的只有与托管无关的部分：

- `scripts/sites-env.mjs` + `tool-environment.mjs` → `scripts/wrangler-env.mjs`（wrangler 日志与注册表目录、关闭遥测），运行时目录 `.sites-runtime/` → `.runtime/`。
- D1/R2 绑定的名称和 ID 移到 `scripts/local-bindings.mjs`，**数值保持原样**：miniflare 用 database id 决定本地 D1 文件名、用 bucket 名决定 R2 目录，改名会让已有本地数据“消失”。
- `/mcp` 是产品自身的接口（`sync_jobs`、`get_job_stats`），保留。
- `npm run dev` / `build` 直接调用 `vinext`。

同时删除只被这些脚手架或已删除的 shadcn 组件使用的依赖。

## 以后要重新接入托管平台

从删除前的提交恢复相关文件：

```powershell
git show a73948f --stat     # P0 完成时的提交，脚手架仍完整
git checkout a73948f -- .openai scripts/vite scripts/connector-preview lib/connector-context.ts lib/connector-contract.mts lib/connector-errors.mts lib/connectors.ts app/chatgpt-auth.ts
```

恢复后需要按 `src/` 新布局调整路径，并在 `vite.config.ts` 中重新加入 `sites()` 插件和 `CONNECTORS` 服务绑定。
