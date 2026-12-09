# 支持的来源

每种招聘系统或公司官网对应 `src/modules/crawling/adapters/` 下的一个文件（`ats/` 是通用招聘系统，`company/` 是公司专用，`community/`、`generic/` 是聚合列表和通用网页），全部登记在 `adapters/registry.ts`。新增适配器的步骤见 [架构说明 · 新增一个招聘来源适配器](architecture.md#新增一个招聘来源适配器)。来源目录与公司抓取配置在 `src/modules/catalog/data/`；按批次的验证清单在 `tools/sources/targets/`。

首页可编辑粗筛条件和完整 AI prompt，设置持久保存在本地数据库，从下一轮同步生效；操作说明、BOSS/快手/Twitch 及追加 10 家公司实测见 [筛选设置与新增来源](design/screening-settings.md)。

- Greenhouse job boards
- Lever postings
- Ashby job boards
- Workday company career sites
- Workable company career sites（含完整 JD）
- 含 Schema.org `JobPosting` JSON-LD 的通用招聘网页
- SimplifyJobs / Pitt CSC 实习与 SimplifyJobs / Coder Quad New Grad 的公开 GitHub JSON 列表
- a16z 投资组合职位板（jobs.a16z.com）

### Simplify 与 GitHub 职位列表

`src/modules/crawling/adapters/community/github-jobs.ts` 支持 [SimplifyJobs 实习列表](https://github.com/SimplifyJobs/Summer2027-Internships) 和 [New Grad 列表](https://github.com/SimplifyJobs/New-Grad-Positions)。无需 GitHub token；从公开原始 JSON 读取在招、可见岗位，按列表收录时间排序并去重，每个来源最多取前 50 条，再访问公开 Simplify 详情取得原始 JD 和工作地点。优先保留公司原始申请链接，使官网与聚合来源沿用现有 URL/指纹去重、规则粗筛、AI 配额及 7 天保留规则。技术栈仍由现有筛选流程依据 JD 提取。

仓库 `date_posted` 是列表收录时间；Simplify 的 `start_date`、`updated_date`、`date_display` 及 JSON-LD 日期也不能保证是公司首次发布日期，均不伪装为今日发布。缺乏可信原网站日期时标为日期未知，按首次发现保留 7 天，重复抓取不续期。Simplify 详情失败时，仅尝试已支持的 Greenhouse、Lever、Workable 单岗位接口；若原网站提供可信发布日期，仍仅抓纽约当天。缺少 JD、详情受限或协议变更会明确报错/标记部分完成，不会用列表标题拼造 JD。

来源页可粘贴这两个仓库根链接、GitHub `blob/.../listings.json`、`raw.githubusercontent.com` JSON 链接，或 Simplify 的 `Top-Summer-Internships-YYYY` 列表链接。其他仓库需提供兼容 Simplify 字段的 JSON 文件；尚未支持任意 README Markdown 表格。年份变化后应更新到仍维护的实习仓库。

`npm run verify:community` 会将以上两个来源添加到本地并逐一验证，通过后启用；不调用 DeepSeek，也不写入正式职位。验证结果保存在 `outputs/community-source-verification.json`，之后正常手动或每小时同步时才进入岗位筛选。无需重新导入全部公司来源。

### a16z 投资组合职位板

`src/modules/crawling/adapters/community/a16z.ts` 读取 [jobs.a16z.com](https://jobs.a16z.com/jobs)。这是 a16z 投资组合里各家公司职位的汇总，所以每个职位的公司名取自职位本身（如 Base Power、OpenAI），不会显示为 “a16z”。列表页在 Next.js 页面数据里内嵌了最新一页（25 条，按发布时间倒序）的结构化职位，含公司名、地点、发布时间和公司自己的 ATS 申请链接；完整 JD 从每个职位在 a16z 板上的详情页（“About the role” 一节）读取。`canonicalUrl` 用公司 ATS 上的职位地址，便于和公司自己的来源去重。

限制：后续页面由浏览器端加载，URL 参数（`page`、`roles`）不会改变服务器返回的结果，所以每次只能读到最新 25 条；如果当天发布的职位超过 25 条，同步记录会给出提示。详情页偶尔限流（HTTP 503），失败的职位只跳过该条，不缓存，下次同步重试。旧的来源记录保存为 `auto`，抓取时按网址自动改用本适配器，无需迁移。

### 公司专用适配器

中国剩余来源和追加 26 家公司的适配、最新实测状态与限制见 [扩展适配报告](reports/expanded-adapters.md)。`npm run verify:expanded` 可在本地逐一重新验证，不调用 DeepSeek、不写入职位。新增协议包括华为校园、快手校园、上海 AI 实验室、北森 pb、Netflix legacy、Pinpoint、Lenovo Avature 和 Cisco Phenom。

`adapters/company/` 与 `adapters/ats/` 实现 Amazon/AWS、Google/DeepMind、AMD Jibe/iCIMS、腾讯、Eightfold（Microsoft/Qualcomm）、Oracle Fusion、SmartRecruiters（Arista/ServiceNow/LLNL）、Apple、Ayar Labs Paycor 和 VAST Data Comeet。

`adapters/ats/` 与 `adapters/company/` 还包括飞书招聘、Moka、北森、Gem，以及 Meta、TikTok、Salesforce、阿里、百度、蚂蚁、美团、京东、小米、网易、小红书、快手和 Dify 的公开职位协议。具体公司覆盖范围、实际连通结果和未接通原因见 [本轮适配清单](reports/requested-adapters.md)。配置和代码存在不代表当前可用；以本地运行时验证为准。

`src/modules/catalog/data/company-profiles.json` 保存公司到招聘系统的显式配置，包含修正后的招聘入口。来源必须通过运行时验证，失败项仍禁用。Microsoft 已能抓取，但分页可能返回 429；Apple 在本地 Worker 中仍返回 403。限流或后续分页失败时，Eightfold 会保留已获取的职位并明确标记“部分完成”。招聘来源页支持逐个重新验证；验证不会调用模型。

验证与统计：

```powershell
npm run test:adapters
node --import tsx tools/sources/verify-runtime-adapters.mjs http://127.0.0.1:4173
node --import tsx tools/sources/report-company-adapters.mjs http://127.0.0.1:4173
```

最后一条命令依赖本次调查生成的 `outputs/company-adapter-audit.json`、`outputs/source-verification.json` 和运行时验证报告；缺失时先运行相应调查脚本。

本地部署和数据路径见 [LOCAL_DEPLOY.md](operations.md)。当前本地数据库位于 `.wrangler/state/`，使用独立调度进程每小时触发同步；无需 Cloudflare 账号。

抓取前应确认目标网站的 robots.txt、服务条款和访问频率政策。对于需要登录、验证码或重度客户端渲染的网站，应新增官方 API 适配器，不应绕过访问控制。
