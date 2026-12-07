# 求职雷达（Job Radar）

在一个本地看板里查看最近几天（默认 7 天，可在“求职偏好”中设置）的技术岗位，按公司、地点和技能筛选职位，再用简历和申请时间线跟进投递进度。职位可手动同步，也可以启动调度器每小时更新。

## 本地运行

需要 Node.js 22.13 或更高版本和 npm。以下命令在包含 `package.json` 的仓库根目录运行。

- **首次运行**：按[本地部署指南](docs/operations.md)安装依赖、构建、初始化数据库并导入招聘来源。DeepSeek 筛选所用的密钥保存在本地 `.env`。
- **已有环境**：运行 `npm start -- --port 4173`，然后打开 [本地看板](http://127.0.0.1:4173)。职位、申请记录和简历使用当前项目的 `.wrangler/state/`。
- **每小时同步**：另开一个终端运行 `npm run scheduler -- --port 4173`。首次定时同步在一小时后触发，页面上的「立即同步」可手动触发。

## 开发与测试

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 编译前端和后端，产物写入 `dist/` |
| `npm run typecheck` / `npm run lint` | 类型检查；ESLint（含模块依赖规则） |
| `npm test` | 全部单元测试，无需启动网站 |
| `npm run smoke -- http://127.0.0.1:4173` | 检查页面与只读接口的字段结构，需先启动本地网站 |
| `npm run test:integration -- <测试实例地址>` | 浏览器与接口集成检查，会写入并清理测试数据；必须显式给地址，请指向测试实例而不是日常使用的 4173 |
| `npm run db:generate` / `npm run db:migrate` | 根据 schema 生成迁移；执行尚未应用的迁移 |

集成检查会写入测试数据或修改设置，建议对单独的本地测试库运行，具体见[本地部署指南](docs/operations.md)。

## 代码在哪里

| 目录 | 内容 |
| --- | --- |
| `src/app/` | 路由层：`(dashboard)/` 页面与外壳、`api/` 接口、`mcp/` |
| `src/modules/` | 业务模块：jobs、sources、crawling（46 个适配器）、sync、screening、applications、resumes、catalog |
| `src/platform/`、`src/shared/` | 运行时适配（Worker env、D1/R2、配置）；通用 UI、i18n 与工具 |
| `src/entrypoints/` | Worker、本地抓取进程、每小时调度器 |
| `db/` | 数据库结构与迁移 |
| `tools/` | 本地启动、迁移、来源维护与诊断、复现工具 |
| `tests/` | 单元测试、`integration/`、`smoke/` |

模块划分、依赖规则和“加一个来源 / 加一个模块”的步骤见 [架构说明](docs/architecture.md)。

## 按任务查文档

- 了解代码结构、模块边界和扩展方式：[架构说明](docs/architecture.md) · [贡献指南](CONTRIBUTING.md)
- 了解职位如何抓取、去重、审核和保留：[职位流水线](docs/design/job-pipeline.md) · [无日期职位判定](docs/design/undated-freshness.md) · [抓取并发与超时](docs/design/crawl-concurrency.md)
- 对接职位、简历和申请数据：[接口参考](docs/api.md) · [申请分析口径](docs/design/application-analytics.md)
- 添加或排查招聘来源：[支持的来源与验证命令](docs/sources.md) · [筛选设置](docs/design/screening-settings.md)
