# 求职雷达（Job Radar）

在一个本地看板里查看最近 7 天的技术岗位，按公司、地点和技能筛选职位，再用简历和申请时间线跟进投递进度。职位可手动同步，也可以启动调度器每小时更新。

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
| `npm test` | 运行 `tests/*.test.mjs` 的全部单元测试，无需启动网站 |
| `npm run test:navigation` | 在浏览器检查桌面和手机导航，需先启动本地网站 |
| `npm run db:generate` | 根据 Drizzle schema 生成迁移文件 |

`npm run test:adapters` 也会运行完整单元测试。申请跟踪、简历管理和筛选设置的集成测试会写入测试数据或修改设置。运行这些检查时使用单独的本地测试库，具体命令见[本地部署指南](docs/operations.md)。

## 代码在哪里

| 目录 | 内容 |
| --- | --- |
| `app/`、`components/` | 职位、申请、简历、来源和同步记录页面，以及共享 UI |
| `app/api/`、`app/mcp/`、`worker/` | HTTP 接口、MCP 工具和 Worker 入口 |
| `lib/`、`data/` | 招聘来源适配器、同步与筛选逻辑，以及来源清单 |
| `db/`、`drizzle/` | 数据库结构和按顺序应用的迁移 |
| `scripts/` | 安装、构建、本地服务和来源维护命令 |
| `scripts/source-diagnostics/` | 排查招聘接口、检查样本和采集页面资源的工具 |
| `tests/`、`tests/integration/` | 单元测试、测试样本，以及需要运行中网站的集成检查 |

## 按任务查文档

- 了解职位如何抓取、去重、审核和保留：[系统设计](docs/architecture.md) · [无日期职位判定](docs/design/undated-freshness.md) · [抓取并发与超时](docs/design/crawl-concurrency.md)
- 对接职位、简历和申请数据：[接口参考](docs/api.md) · [申请分析口径](docs/design/application-analytics.md)
- 添加或排查招聘来源：[支持的来源与验证命令](docs/sources.md) · [筛选设置](docs/design/screening-settings.md)
