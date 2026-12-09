# 接口

本地服务默认使用 `http://127.0.0.1:4173`。以下路径均相对于服务根地址。

## 职位与筛选

- `GET /api/jobs?page=1&q=&location=&type=&period=all`：只查询当前策略通过的职位，每页 50 条，返回分类、技术栈、待审核数与分页；支持 `period=today` 和跨页搜索。
- 显示范围（按 AI 标签过滤，改范围不需要重新审核）：`countries=CN,US`、`levels=internship,new_grad,junior,mid,senior`、`categories=…`（逗号分隔，任一匹配）、`maxYears=N`（隐藏 JD 明确要求超过 N 年的职位，未写明年限的保留）、`restricted=hide`（隐藏要求公民身份、安全许可或绿卡的职位）、`view=all`（明确表示不限范围）。旧的单值 `level`、`category` 仍然可用。没有任何范围参数时不过滤；首页会把默认范围显式带上。
- `GET/PUT /api/jobs/view`：读取或保存首页默认范围 `{ countries, levels, categories, maxYears, hideRestricted }`（空数组表示全部；全选也存为空数组）。无效输入返回 400。
- `tags=python,kubernetes`（`/api/jobs` 与 `/api/resumes` 均支持）：按技术栈筛选，多个 tag 必须同时满足；别名会归一化（k8s = Kubernetes），且精确匹配（`java` 不匹配 JavaScript）。
- 只返回当前求职偏好范围内的职位（国家、级别、方向），保留期也来自求职偏好。`hidden=exclude|include|only`（默认 exclude）与 `seen=unseen`：按“已隐藏”“已看过”标记筛选。
- `PUT /api/jobs/:id/mark`：`{ "seen": true }` 标记已看过（保留第一次时间）；`{ "hidden": true, "reason": "irrelevant|level|location|company|other" }` 隐藏，`{ "hidden": false }` 取消。标记按去重键保存，职位重新抓取后仍然有效；职位消失 60 天后清理。职位列表每条返回 `seen_at`、`hidden_at`、`hidden_reason`。
- 匹配度：`/api/jobs` 的每条职位带 `match`（`{ score: 0–100, matched, missing, resume: { id, name, version } }`），是简历库中技能覆盖率最高的简历；JD 没有技能或没有简历有技术栈时为 `null`。`sort=match` 按匹配度从高到低排序（同分按发布时间），否则按发布时间。响应另带 `sort` 和 `resumeCount`。计算见 `src/modules/screening/domain/match.ts`。
- `GET /api/jobs/tags?<与 /api/jobs 相同的参数>`：当前筛选结果中最常见的 40 个技术栈及数量。
- `GET /api/resumes/tags`：简历库中全部技术栈及每个的简历数。
- `GET /api/ai/status`：返回是否配置密钥（不返回密钥）、模型、候选队列数、纽约日期的每日额度/已用/剩余/重置时间、错峰审核状态（`offPeakOnly`、`peakWindows`、`peakNow`、`offPeakAt`、`nextPeakAt`）、本月请求次数及 token 用量（按模型和高峰/低谷分组，`usage[].peak`），以及本地规则抽样检查 `ruleAudits`（近 30 天每条规则的检查数和 AI 认为相关的数量、待检查样本数、相关的例子）。
- `GET/PATCH /api/ai/settings`：读取或修改每日 AI 额度 `{ dailyLimit }`，或错峰审核 `{ offPeakOnly, peakWindows }`（UTC `HH:MM-HH:MM`，最多 6 段，仅周一至周五生效）。开启错峰后，高峰时段的 AI 请求会推迟到低谷后的同步；`POST /api/sync?reviewOnly=1&allowPeak=1` 可确认按高峰价立即审核。
- `GET/PATCH /api/ai/screening`：读取或修改 AI 判断说明 `aiPrompt`（只是“哪些工作算相关技术岗位”这一段，插在固定规则中间；级别、地点、经验年限、身份要求和输出格式由固定规则决定）和抓取设置 `profile`（`technicalOnly`；`requiredKeywords`/`excludedKeywords`/`extraTechnicalKeywords` 每组最多 50 个、每个最多 80 字符；`retentionDays` 1–30；`undatedLimit` 0–200），共用一个 `version`，过期版本返回 409。PATCH 体为 `{ aiPrompt?, profile?, version }`，至少带一项，省略的保留原值。国家、级别、方向不再是 profile 字段（传入返回 400），改为首页的显示范围。GET 返回的 `settings.coarse` 是由 profile 推导出的本地初筛规则（只读）。GET 另返回 `ruleRejections`：最近 7 次同步平均每次被本地粗筛排除的数量（按 level、location、role、keyword 等原因）。

## 申请记录

- `GET /api/applications/analytics`：读取申请分析数据。每条带 `timeline`（状态、时间、面试轮次 `detail`）、`status` 和申请时的匹配度 `matchScore`；阶段转化、停留天数、回复曲线和匹配度分组在前端用 `src/modules/applications/domain/analytics-view.ts` 计算。
- `GET /api/applications?page=1&q=&status=`：每页 50 条申请记录，支持搜索和状态筛选。`board=1` 时不分页，一次返回最多 500 条供看板使用。响应总带服务器时间 `now`，用于计算阶段停留天数。
- `GET /api/applications/resume-usage`：每份简历的投递次数、有回复数（进入筛选、面试、offer 或被拒）、已有结果数（`matured`，除仍在等待和已撤回外）和最近一次投递时间。
- `POST /api/applications`：传入 `{ "jobId": 123 }` 创建职位快照，重复添加返回已有记录。可选 `resumeId`（通常是职位的推荐简历）：只在新建记录时选中这份简历的当前版本。
- `GET /api/applications/follow-ups`：需要跟进的申请（收藏 3 天未投、投递、筛选或笔试 / OA 7 天无进展、投递 18 天以上快要算作没回音、面试后 5 天无消息），最紧急的在前。规则见 `src/modules/applications/domain/follow-up.ts`。
- `POST /api/applications/:id/snooze`：`{ "days": 1–30 }`，在跟进列表中隐藏一段时间；不改变记录版本。状态变化时自动取消。
- `GET/PATCH/DELETE /api/applications/:id`：读取资料与时间线、保存资料、移除记录。PATCH 传入 `resume,email,applied_at,status,status_at,version`；日期使用含时区的 ISO 时间，过期版本返回 409。状态为 `saved|applied|screening|oa|interview|offer|accepted|rejected|withdrawn`（`oa` = 笔试 / OA）。
- 面试轮次：`status` 为 `interview` 时可传 `stage_detail`（一面、二面、三面、终面或最多 40 字的自定义文本，`null` 表示未细分）；其他状态传非空值返回 400。省略时状态不变则保留原轮次，状态改变则清空。轮次变化（状态不变）也会在时间线新增一条事件，事件的 `detail` 为新轮次。
- PATCH 可额外传 `resume_id,resume_version` 选择简历库版本；传 `resume_id:null` 取消选择，省略这两项保留原选择与快照。`resume_snapshot` 为只读字段。

## 简历与附件

- `GET /api/resumes?page=1&q=`：搜索简历名称、目标岗位、说明与技术栈，每页 12 份，不返回正文。
- `POST /api/resumes`：创建简历，必填 `name,target_role`；可选 `summary,created_at,tech_stack,content`，日期须为含时区的 ISO 时间。
- `GET/PATCH/DELETE /api/resumes/:id`：读取完整简历、部分修改、删除。PATCH 和 DELETE 必须带 `version`；过期版本返回 409。
- `POST /api/resumes` 和 `PATCH /api/resumes/:id` 也接受 `multipart/form-data`：`data` 为原 JSON 资料字符串，`pdf` 为文件；移除附件时使用 `remove_pdf=true`，不能同时上传和移除。未传附件字段时保留原文件。
- `GET /api/resumes/:id/pdf`：内嵌读取 PDF，支持单段 `Range`；加 `?download=1` 下载。不提供公开存储键，未上传或已删除时返回 404。

## 招聘来源

- `GET/POST /api/sources`：读取或添加招聘来源。POST 传 `{ name, url, adapter? }`；`adapter` 省略或为 `auto` 时按 URL 识别，指定时必须是已注册的适配器 ID，否则返回 400。
- `POST /api/sources/import-registry`：导入仓库内维护的来源清单。
- `POST /api/sources/:id`：验证指定来源。
- `PATCH /api/sources/:id`：`{ "paused": true|false }` 暂停或恢复一个来源；`PATCH /api/sources`：`{ "ids": [..], "paused": .. }` 批量操作。暂停的来源不参与同步，已有职位按保留期自然过期；`enabled` 仍只表示最近一次验证是否成功。
- `DELETE /api/sources/:id`：删除来源及对应职位。

## 同步与健康检查

- `POST /api/sync?reviewOnly=1`：处理已有待审记录及候选队列，共享每日额度、运行锁、进度和取消功能。
- `POST /api/sync`：手动执行一次完整同步。
- `GET /api/sync/progress`：读取来源阶段、耗时、计数及错误；同步长请求用 JSON 空白心跳保持连接。
- `GET /api/sync/runs?page=1`：分页读取同步历史。
- `POST /api/sync/cancel`：传入 `{ "runId": 123 }` 取消指定同步。状态依次为 `running → cancelling → cancelled`，中止网络请求及后续来源，保留已入库职位；不影响下一次每小时同步。
- `GET /api/health`：检查数据库，并返回求职偏好中的保留天数 `retentionDays`。
- `POST /mcp`：暴露 `sync_jobs` 与 `get_job_stats` 给定时云任务。
