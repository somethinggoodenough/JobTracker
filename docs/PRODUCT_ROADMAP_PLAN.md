# 产品改进实现方案（四个阶段）

| 项目 | 内容 |
| --- | --- |
| 状态 | 阶段 1–4 已实现，等待合并（决定见第 6 节） |
| 日期 | 2026-12-07 |
| 前提 | 架构重构（`refactor/architecture-plan`）已合并到 `main`；以下所有路径都以重构后的结构为准，见 [架构说明](architecture.md) |
| 范围 | ① 快速见效 ② 界面重组 ③ 爬虫范围可配置 ④ 匹配度与申请统计第二版 |

## 0. 总体安排

| 阶段 | 内容 | 规模 | 主要风险 |
| --- | --- | --- | --- |
| 1 | 修复集成测试；简历和职位按 tag 筛选；来源暂停；需要跟进；自动备份；开机自启（可选） | M | 低 |
| 2 | 四个入口的新信息架构；发现页三栏布局；职位“已看 / 隐藏”；申请看板；设置页；统一取数据的 hook | L | 中：改动面最大，靠集成测试兜底 |
| 3 | 求职偏好：国家、级别、岗位方向、保留天数、无日期抓取上限可配置 | M | 中：影响 AI 校验、缓存和保留期 |
| 4 | 投递前的匹配度与推荐简历；阶段转化、阶段停留、流向图、按投递周的回复曲线、面试细分轮次、匹配度与回复率 | L | 低到中：以新增为主 |

**做法**

- 每个阶段一个分支、一个 PR。阶段内部每个小项一个提交，可以单独回滚。
- 新代码遵守现有规则：SQL 只写在模块的 `server/` 中；纯计算写在 `domain/` 中并配单元测试；UI 只从模块 index 引入类型；文案写在本模块的 `ui/messages.ts`。
- 涉及表结构时：先改 `db/schema.ts`，再用 `npm run db:generate` 生成迁移；迁移只做加法（加表、加列），不删除用户数据。
- 每个阶段的通用验收：`typecheck`、`lint`（0 error）、`npm test`、`build`、smoke、集成测试全部通过（阶段 1 修复后，集成测试应当全绿）。
- 涉及界面的阶段，桌面和手机宽度、中文和英文都要人工过一遍。

---

## 阶段 1：快速见效

### 1.0 修复 4 个原本就失败的集成测试

先做这一步，后面的改动才有可靠的安全网。

| 测试 | 原因 | 修法 |
| --- | --- | --- |
| `test-applications` | 申请保存的分类快照多了 `visaSponsorship: { status: "unclear" }`，测试的预期值是加签证功能之前写的 | 改成断言关键字段，不再对整个对象做 `deepEqual`；或者把 `visaSponsorship` 加进预期值 |
| `test-ai-settings` | 等待“保存额度”超时 | 先确认是选择器失效，还是保存接口的返回变了，再按结果修改 |
| `test-broad-screening` | 第 49 行的断言失败 | 同上，先定位再修 |
| `test-cancel-sync` | 只启用少量来源时，它们在测试的 2 秒等待内就全部抓完，找不到状态为“已取消”的来源 | 测试自己起一个本地 HTTP 服务，每个请求延迟 10 秒才响应，再通过 API 添加一个指向它的来源，保证取消时一定有来源还在抓取。测试结束后删除这个来源 |

验收：`npm run test:integration -- <测试实例地址>` 对测试库全部通过。

### 1.1 简历和职位按 tag 筛选

**问题**：简历搜索是把关键词对存储的 JSON 文本做子串匹配，`Java` 会命中 `JavaScript`；不能点 tag 筛选，也没有每个 tag 的数量。职位只能搜标题、公司和 JD 全文，不能按 AI 提取的技术栈筛。

**数据**：新增两张派生表，存归一化后的 tag（复用 `screening/domain/tech-aliases.ts` 的 `normalizeTechnologies`，比如 k8s 和 Kubernetes 视为同一个）。

```text
resume_tags(resume_id INTEGER REFERENCES resumes(id) ON DELETE CASCADE, tag TEXT, PRIMARY KEY(resume_id, tag))
job_tags(job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE, tag TEXT, PRIMARY KEY(job_id, tag))
索引：(tag) 各一个
```

- `resume_tags` 在简历新增、修改时由 `resumes/server/resume-repository.ts` 同步写入（同一个 batch）。
- `job_tags` 在 `sync/server/ingest.ts` 写入或更新已通过职位时同步写入；职位被删除时级联删除。
- 迁移里附带一次性回填：读取现有简历的 `tech_stack` 和现有职位 `ai_analysis.techStack`。回填需要 JS 归一化，所以放在 `tools/db/backfill-tags.mjs`，由 `db:migrate` 之后自动执行一次（以迁移记录表里是否存在这个迁移为准）。

**接口**

- `GET /api/resumes?tags=python,kubernetes`：多个 tag 取交集（AND），精确匹配归一化后的值。`q` 仍匹配名称、目标岗位、说明，并对 tag 做前缀匹配，不再对 JSON 文本做子串匹配。
- `GET /api/resumes/tags`：返回 `[{ tag, count }]`，按数量排序。
- `GET /api/jobs?tags=...`：同样语义，与现有筛选条件叠加。
- `GET /api/jobs/tags?<当前筛选条件>`：返回当前筛选结果里出现最多的前 40 个 tag 及数量。

**界面**

- 简历卡片、职位卡片和职位详情上的 tag 都可以点击，点击即加入筛选。
- 列表上方显示已选 tag（可单个移除、一键清空）；旁边一个“技术栈”下拉，列出 tag 和数量，可搜索。
- 筛选条件写进 URL 参数（`?tags=go,python`），刷新、后退都能保留。

**测试**：归一化与交集语义的单元测试；`resume_tags` 随简历修改同步；职位重新审核后 tag 更新；`Java` 不命中 `JavaScript`。

### 1.2 来源暂停

**问题**：现在只能删除来源，删除会连带删掉它的职位。`sources.enabled` 的含义其实是“最近一次验证是否成功”，验证失败会把它置 0，所以不能直接拿来做用户的暂停开关，否则下次验证就会覆盖用户的选择。

**数据**：`sources` 增加 `paused INTEGER NOT NULL DEFAULT 0`、`paused_at TEXT`。

**后端**

- 同步只抓取 `enabled = 1 AND paused = 0` 的来源（`sync/server/orchestrator.ts`）。
- 验证不改 `paused`。暂停中的来源仍然可以手动验证。
- 新接口 `PATCH /api/sources/:id`，body 为 `{ paused: boolean }`。
- 暂停来源的已有职位保留，按正常保留期过期。

**界面**：来源卡片加启用/暂停开关；来源列表加状态筛选（全部、运行中、已暂停、验证失败）和批量暂停。

### 1.3 需要跟进

**规则**（纯函数，`applications/domain/follow-up.ts`，阈值做成导出常量）：

| 情况 | 条件 | 提示 |
| --- | --- | --- |
| 收藏了但没投 | 状态 `saved`，创建超过 3 天 | 去投递，或者移除 |
| 投递后没动静 | 状态 `applied`，最近一次状态变化超过 7 天 | 发跟进邮件 |
| 面试后没消息 | 状态 `interview`，最近一次状态变化超过 5 天 | 询问面试结果 |
| 快要算作没回音 | 投递 18–21 天、仍无回复 | 最后一次跟进 |

**数据**：`applications` 增加 `follow_up_snoozed_until TEXT`，用于“稍后提醒”。

**接口**：`GET /api/applications/follow-ups` 返回需要跟进的申请及原因；`PATCH /api/applications/:id` 支持 `follow_up_snoozed_until`。

**界面**：申请页顶部固定一栏“需要跟进（N）”，每条可以打开、改状态，或稍后提醒（3 天 / 7 天）；导航上的“申请”显示数量角标。

### 1.4 自动备份

所有数据只在 `.wrangler/state` 这一份。

- 新增 `tools/db/backup.mjs` 和 `npm run db:backup`：把 `.wrangler/state` 复制到 `backups/<时间戳>/`（目录可用 `JOB_RADAR_BACKUP_DIR` 指定，默认放在仓库外的 `../job-radar-backups`，避免误提交），保留最近 10 份。
- 检测到本地网站正在运行时拒绝执行，并提示先停服务，避免复制到不一致的 SQLite 文件。
- `npm run db:migrate` 在执行任何迁移前自动备份一次。
- `npm start` 启动前，如果当天还没有备份，自动备份一次（此时服务尚未启动，复制是一致的）。

### 1.5 开机自启（可选）

- `tools/dev/install-autostart.ps1`：在 Windows 任务计划程序中注册登录时启动的任务，后台运行 `npm start` 和 `npm run scheduler`，日志写到 `.runtime/logs/`。
- `tools/dev/uninstall-autostart.ps1`：删除任务。
- `docs/operations.md` 补充说明。

---

## 阶段 2：界面重组

### 2.1 信息架构

| 入口 | 路由 | 内容 |
| --- | --- | --- |
| 发现 | `/` | 职位筛选、列表、详情 |
| 申请 | `/applications` | 看板（默认）、列表、分析三个标签 |
| 简历 | `/resumes` | 简历库 |
| 设置 | `/settings/sources`、`/settings/screening`、`/settings/profile`（阶段 3）、`/settings/runs` | 来源、筛选规则与 AI 额度、求职偏好、同步记录 |

- 旧地址 `/sources`、`/runs` 重定向到新地址；`/today` 保持重定向到 `/applications`。
- `src/app/(dashboard)/nav.ts` 改为 4 项；设置下的子页面用页内标签切换。

### 2.2 外壳

- 顶栏：Logo、4 个入口、同步状态胶囊（空闲时显示“上次同步 x 分钟前”，同步时显示进度百分比和“取消”）、语言切换。
- 点同步胶囊打开右侧抽屉，里面是现在的 `SyncProgressPanel`。进度面板不再插在页面内容上方。
- 首页的大标题区和“系统状态”卡片去掉，改为列表上方的一行摘要：今日新增 N · 当前职位 N · 活跃公司 N。
- 顶栏“来源”弹窗去掉（和设置页重复）。空状态里的“添加来源”改为跳转到设置页。

### 2.3 发现页（三栏）

```text
≥1280px：筛选栏 | 职位列表 | 职位详情
768–1279px：列表 + 右侧详情抽屉，筛选收进“筛选”按钮
<768px：列表；点开后全屏详情
```

- **筛选栏**：搜索、岗位方向、级别、公司国家、地点、工作方式、技术栈（1.1）、包含存量、显示已隐藏。
- **列表顶部**：已选条件以小标签显示，可单个移除；排序（发布时间；阶段 4 加“匹配度”）；结果数。
- **职位卡**：公司、职位、地点、发布时间或“新出现”、分类标签、前 5 个技术栈；未看过的显示“新”；右侧按钮：加入申请、隐藏。
- **详情**：JD、分类依据、签证标注；按钮：申请（打开申请编辑，预选推荐简历，阶段 4）、打开原链接、隐藏（可选原因）。
- **键盘**：`j`/`k` 上下移动，`Enter` 打开，`a` 加入申请，`x` 隐藏，`/` 聚焦搜索。
- 筛选、排序、当前选中的职位都写进 URL 参数。

### 2.4 职位“已看 / 隐藏”

**数据**：

```text
job_marks(job_key TEXT PRIMARY KEY,   -- jobs.dedupe_key：职位被重新抓取后仍然对得上
          seen_at TEXT, hidden_at TEXT, hidden_reason TEXT, updated_at TEXT NOT NULL)
```

- 在详情里打开即记为已看；“新”标记 = 未看过且在保留期内。
- 默认不显示已隐藏的职位；隐藏原因可选：不相关、级别不符、地点不符、公司不考虑、其他。
- 同步时清理 60 天以前、且对应职位已不存在的记录。
- 接口：`PUT /api/jobs/:id/mark`，body 为 `{ seen?: true, hidden?: boolean, reason? }`；`listJobs` 返回 `seen`、`hidden` 字段，并支持 `hidden=include`。
- 隐藏原因先只做存储和统计。以后可以把它作为反例交给 AI 筛选，这一步不在本方案范围内。

### 2.5 申请看板

- 列：待申请、已申请、筛选中、面试中、Offer。已拒绝、已撤回、已接受收在最右侧一列，默认折叠。
- 拖动卡片即修改状态（HTML5 原生拖放，不引入新依赖）；每张卡片也有“改状态”菜单，供键盘和手机使用。
- 修改状态走现有的 `PATCH /api/applications/:id`，自动写入时间线。界面先乐观更新，收到 409 时回滚并提示“已在其他窗口修改”。
- 卡片显示公司、职位、所用简历、在当前阶段已停留天数、跟进提示（1.3）。
- 原来的列表视图保留为“列表”标签；分析为“分析”标签。

### 2.6 简历页

每张简历卡片显示：用于几条申请、回复率（分子/分母，规则和分析页一致）、最近一次使用时间。数据来自 `applications` 的 `resume_id`，在 `resumes/server` 加一个聚合查询。

### 2.7 统一取数据的方式

- 新增 `src/shared/ui/use-api.ts`：一个通用 hook，负责发请求、取消过期请求、loading、错误、重新获取，依赖变化时自动重取。
- 各页面改用它，不再各自手写 `useEffect + fetch`。这能消除现有的 16 条 React Hooks lint 警告；清零后把这三条规则恢复为 error。
- 补几个共享组件：`Chip`、`Drawer`、`Tabs`、`EmptyState`，放在 `src/shared/ui/`。

### 2.8 验收

- 集成测试按新路由更新（导航、语言、分页三个测试改动最大），smoke 基线的页面列表随之更新。
- 新增集成测试：看板拖动改状态并写入时间线；隐藏职位后默认不再出现；URL 参数恢复筛选条件。
- 人工检查：桌面、平板、手机三种宽度；中英文各一遍。

---

## 阶段 3：爬虫范围可配置（求职偏好）

### 3.1 现在写死的地方

| 限制 | 位置 |
| --- | --- |
| 国家只允许 CN、US | `screening/domain/classification.ts` 的类型；`screening/server/classifier.ts` 的 `parseDecision` 校验；`AI_RESPONSE_CONTRACT`；粗筛 `rejectForeignLocations` 的国家正则；Salesforce 适配器 |
| 级别只允许实习、应届、初级 | `careerLevels`；`parseDecision`；`AI_RESPONSE_CONTRACT` |
| 16 个岗位分类全部接受 | `jobCategories`；默认 prompt |
| 保留 7 天 | `sync/server/orchestrator.ts`（2 处）、`sync/server/ingest.ts`、`jobs/server/job-query.ts`、`crawling/engine/policy.ts`，以及 `/api/health`、MCP 描述中的文字 |
| 无日期职位每个来源最多 50 条 | `crawling/engine/policy.ts` 的 `UNKNOWN_DATE_LIMIT` |
| 公司国家筛选只有中国、美国 | `catalog/data/company-countries.json`、`jobs/server/job-query.ts` |

### 3.2 数据

`screening_settings` 增加 `profile_json TEXT`，和现有的粗筛条件、prompt 一起做版本检查。结构（zod 校验）：

```ts
type SearchProfile = {
  countries: string[];        // ISO 3166 两位代码，至少 1 个；默认 ["CN", "US"]
  careerLevels: CareerLevel[]; // internship | new_grad | junior | mid；默认前三个
  categories: JobCategory[];   // 默认全部 16 个
  retentionDays: number;       // 1–30，默认 7
  undatedLimit: number;        // 0–200，默认 50
};
```

- 级别新增 `mid`（中级，最低经验要求 3–5 年），默认不选；选中后粗筛的“最低经验年限”上限随之放宽。
- 国家名称和别名（中英文）放在 `catalog/domain/countries.ts`，先覆盖约 20 个常见国家，供粗筛和 AI 契约使用。

### 3.3 后端改动

1. **集中读取**：`screening/rules/context.ts` 的运行上下文里加入 profile；新增 `retentionCutoff(profile, now)`，替换 3.1 中所有写死的 7 天。
2. **AI 契约**：`AI_RESPONSE_CONTRACT` 改为 `buildResponseContract(profile)`，按 profile 生成允许的国家、级别、分类列表。
3. **prompt**：默认 prompt 改为模板，使用 `{{countries}}`、`{{careerLevels}}`、`{{categories}}` 占位符，调用前替换。如果用户自定义过 prompt 且里面直接写了 CN/US，设置页给出提示，并提供“插入占位符”按钮。
4. **校验**：`parseDecision` 按 profile 校验国家、级别、分类，不再写死。
5. **粗筛与抓取期过滤**：`rejectForeignLocations` 改为“排除不在目标国家的岗位”，使用 3.2 的国家别名；`crawling/engine/filters.ts` 的 `CrawlFilters` 改为传入允许的国家列表，Salesforce 适配器随之修改。
6. **无日期上限**：`UNKNOWN_DATE_LIMIT` 改为从 `CrawlFilters` 读取 `undatedLimit`，本地抓取进程通过请求体收到这个值（和现在的 `coarse` 一样）。
7. **缓存**：`screeningIdentity` 纳入 profile，修改范围后旧的 AI 判断缓存自动失效。这是预期行为，但会产生重新审核的费用，见 3.4。
8. **已入库的职位**：缩小范围时不删除已有职位，`job-query` 按当前 profile 过滤显示；扩大范围只影响之后抓到的职位。
9. **公司国家筛选**：`company-countries.json` 的键改为任意国家代码；发现页的“公司国家”选项从数据里读取。
10. **统计粗筛原因**：每次同步按原因记录被粗筛排除的数量（地点、级别、资深、非技术、关键词），写入 `scrape_runs` 的新列 `rule_rejections_json`，供 3.4 估算使用。

“有日期的职位只抓纽约当天”这条暂不改。它和无日期职位的台账、“今日新增”的判断绑在一起，改动风险高、收益不确定；如有需要单独立项。

### 3.4 界面：设置 → 求职偏好

- 表单：目标国家（多选，可搜索）、级别（勾选）、岗位方向（勾选，附说明）、保留天数、每个来源无日期职位上限。
- 保存前显示影响估算：根据最近 7 次同步的粗筛原因统计，估算“放宽后每天大约多出 N 条需要 AI 审核的候选，对应每日额度的 X%”；修改会使 AI 判断缓存失效，并提示可能的重新审核费用。
- 保存后，从下一次同步开始生效（和现有筛选设置一致）。

### 3.5 测试

- `parseDecision`、`buildResponseContract`、`retentionCutoff`、国家别名匹配的单元测试，覆盖默认值和自定义值。
- 默认 profile 下的行为必须与现在完全一致：现有的筛选测试和适配器基线测试不改预期值也能通过。
- 集成测试：修改 profile 后筛选设置页正确保存，冲突时提示。

---

## 阶段 4：匹配度与申请统计第二版

### 4.1 匹配度（投递之前）

**计算**（纯函数，`screening/domain/match.ts`，职位页和申请分析共用）：

```text
输入：JD 技术栈（ai_analysis.techStack，归一化）、简历 tag（归一化）、简历目标岗位
得分 = 命中技能数 / JD 技能数（JD 没有技能时不打分）
输出：{ score: 0–100, matched: string[], missing: string[] }
```

- v1 只按技能覆盖率计算，结果可解释。AI 目前不区分“必须”和“加分”技能；如果以后要区分，需要扩展 AI 返回格式并升级缓存版本，单独评估。
- **职位列表**：`listJobs` 一次性读取所有简历的 tag（数量很少），为每个职位算出最匹配的简历和得分，返回 `match` 字段。
- **按匹配度排序**：当前筛选结果在 7 天内一般只有几百条，先取出 id 和技术栈在内存中计算、排序，再分页。数据量变大时再考虑预计算。
- **界面**：职位卡显示匹配度；详情显示已命中和缺少的技能、推荐简历，以及“用这份简历申请”按钮；申请编辑器默认选中推荐简历。

### 4.2 面试细分轮次

- `applications` 增加 `stage_detail TEXT`，`application_events` 增加 `detail TEXT`。
- 新增状态 `oa`（笔试/OA），位于“筛选中”和“面试中”之间。
- 面试中可选轮次：一面、二面、三面、终面，或自定义文本。
- 修改轮次也写入时间线（状态不变，detail 变化）。
- 历史数据没有轮次，统计中显示为“面试（未细分）”。

### 4.3 统计口径（在现有设计文档基础上扩展）

现有口径（投递判定、`outcome`、21 天没回音、回复率 = 有回复 ÷ 已成熟，并且总是显示分子分母）全部保留。新增：

1. **阶段转化**：对每一对相邻阶段（投递→筛选、筛选→OA、OA→面试、面试各轮之间、面试→Offer），转化率 = 到达下一阶段的数量 ÷ 到达当前阶段且已有结论的数量。仍停留在当前阶段、且停留时间不足该阶段阈值的申请不计入分母，避免低估。
2. **阶段停留**：每个阶段停留天数的中位数和范围，根据时间线计算。
3. **流向图**：投递 → 筛选 → OA → 面试 → Offer，每一步的流失分别流向“被拒”“没回音”“撤回”。用 SVG 自绘，不引入新依赖。
4. **按投递周的回复曲线**：按投递周分组，画出“投递后第 N 天累计收到回复的比例”。只统计已满 N 天的申请，所以最近投的申请不会拉低曲线。
5. **匹配度与结果**：按匹配度分段（<40、40–70、≥70）对比回复率和面试率；匹配度用申请时保存的简历快照和 JD 快照计算，不受之后简历修改的影响。
6. **小样本**：所有比率旁边都显示 n/N；N < 5 的格子置灰并注明“样本不足”。

所有计算放在 `applications/domain/analytics-view.ts`（纯函数，配单元测试）；`applications/server/analytics.ts` 额外读取时间线的 `detail` 和计算匹配度所需的数据。

### 4.4 界面

分析标签页的顺序：KPI → 阶段转化表与流向图 → 回复曲线 → 匹配度与结果 → 原有的技能缺口和分组对比。图表之间保留现有的联动筛选（点击一个元素，其他图表高亮相关申请）。

### 4.5 测试

- 匹配度：别名归一化、JD 无技能、简历无 tag 的边界情况。
- 阶段转化：只到某一阶段就被拒、跳过阶段（直接从投递到面试）、仍在等待的申请。
- 回复曲线：只计入已满 N 天的申请。
- 集成测试：职位卡显示匹配度，申请编辑器预选推荐简历，看板设置面试轮次后写入时间线。

### 4.6 实现说明（2026-12-08）

- 阶段转化的“下一阶段”按“进入后续任一阶段”计算：直接从投递进入面试的申请计入投递的转化，但不计入筛选和 OA 的分母。被拒、没回音进入分母，撤回和仍在等待不进入。
- “没回音”的阈值：投递和筛选 21 天，笔试 / OA 和面试 14 天，从这个阶段的最后一次状态变化算起。
- 面试轮次的转化：进入更晚的轮次或收到 Offer 算通过；历史上没有记录轮次的面试归为“面试（未细分）”。
- 原来的“申请漏斗”卡片由“阶段转化”表和“申请流向”图替代。每周投递柱状图和匹配度 × 结果散点图保留。
- 职位推荐简历只考虑填写了技术栈的简历；同分时取最近更新的那份。

---

## 5. 不在本方案范围

- 接入混元 Hy4 Flash：已经有 `LlmProvider` 接口，按 BACKLOG 的评估方案单独做。
- 把“隐藏原因”作为反例交给 AI 筛选。
- 新职位的通知（每日摘要邮件或系统通知）。
- 有日期职位的抓取窗口从“纽约当天”改为“近 N 天”。
- 同步编排器的完整拆分（架构说明中的遗留项）。

## 6. 待决问题

| # | 问题 | 建议 |
| --- | --- | --- |
| 1 | 多个 tag 筛选时取交集（全部满足）还是并集（任一满足）？ | 默认交集；需要时再加切换 |
| 2 | 备份放在哪里、保留几份？ | 仓库外的 `../job-radar-backups`，保留 10 份 |
| 3 | 是否需要开机自启（1.5）？ | 需要的话阶段 1 一起做 |
| 4 | 求职偏好的国家范围先支持哪些？ | 先覆盖约 20 个常见国家，名单在实现前给你确认 |
| 5 | 级别是否加入 `mid`（3–5 年经验）？ | 加入但默认不选 |
| 6 | 面试轮次用固定选项还是允许自定义？ | 固定选项（一面、二面、三面、终面）加自定义文本 |
| 7 | 申请看板默认是否显示终态列？ | 默认折叠 |

### 决定（2026-12-07）

1. 多个 tag 取交集。
2. 自动备份（1.4）暂不做。
3. 不做开机自启（1.5）。
4. 求职偏好的国家只有中国、美国，不做国家扩展；3.2 的 `countries` 只能是 CN、US 的非空子集，3.3 第 5、9 项中与多国家相关的改动取消。
5. 级别：增加 `mid`、`senior`。求职偏好里可以选择要哪些级别，也可以不限级别（`careerLevels` 为空表示不限）。不论是否限定，AI 都会判断级别并写入职位的分类，列表上以 tag 显示并可用于筛选。不限级别时，粗筛中的“需要初级信号”“排除资深职位”“最低经验年限”自动关闭。
6. 面试轮次允许自定义文本。
7. 申请看板的终态列默认折叠。
