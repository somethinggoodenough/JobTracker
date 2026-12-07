# 贡献指南

## 提交前

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

CI（`.github/workflows/ci.yml`）在每个 PR 上运行这四项。改动涉及页面、接口或同步时，再启动本地网站，运行：

```powershell
npm run smoke -- http://127.0.0.1:4173
npm run test:integration -- http://127.0.0.1:4173   # 会写入并清理测试数据，建议使用测试库
```

## 约定

- 代码按模块组织，规则见 [架构说明](docs/architecture.md)。ESLint 会拒绝越界引用。不要用 `eslint-disable` 绕过依赖规则：要么调整设计，要么在 `eslint.config.mjs` 中明确修改依赖表并写明原因。
- SQL 只写在模块的 `server/` 中。路由只负责解析输入、调用模块 index 中的服务、映射错误。
- 预期内的失败（不存在、冲突、参数无效）抛 `AppError`（`src/shared/lib/errors.ts`），状态码和文案由它带出。
- 环境变量只在 `src/platform/config.ts` 中读取。
- 适配器 ID 存在数据库里，发布后不能改名。`tests/adapter-baseline.test.mjs` 会拦住改名。
- UI 文案写中文原文，英文译文放在本模块的 `ui/messages.ts`。
- 数据库变更：改 `db/schema.ts`，运行 `npm run db:generate` 生成迁移，提交生成的 SQL 与 `meta/`。

## 常见任务

- 新增招聘来源、LLM 供应商或功能模块：见 [架构说明 · 扩展点](docs/architecture.md#扩展点)。
- 维护来源目录：见 [支持的来源](docs/sources.md)。
- 本地运行与升级数据库：见 [本地部署指南](docs/operations.md)。
