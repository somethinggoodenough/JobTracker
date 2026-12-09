import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { DEFAULT_DAILY_AI_LIMIT } from "../src/modules/screening/budget/ai-settings";

export const sources = sqliteTable("sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  adapter: text("adapter").notNull().default("auto"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  // User pause, independent of `enabled` (which tracks whether the last verification succeeded).
  paused: integer("paused", { mode: "boolean" }).notNull().default(false),
  pausedAt: text("paused_at"),
  lastSuccessAt: text("last_success_at"),
  lastError: text("last_error"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("sources_url_unique").on(table.url)]);

export const jobs = sqliteTable("jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourceId: integer("source_id").notNull().references(() => sources.id),
  sourceExternalKey: text("source_external_key").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  canonicalUrl: text("canonical_url").notNull(),
  applyUrl: text("apply_url"),
  company: text("company").notNull(),
  title: text("title").notNull(),
  location: text("location").notNull().default("未注明"),
  workplaceType: text("workplace_type"),
  employmentType: text("employment_type"),
  department: text("department"),
  salary: text("salary"),
  description: text("description").notNull().default(""),
  postedAt: text("posted_at").notNull(),
  publicationVerified: integer("publication_verified", { mode: "boolean" }).notNull().default(false),
  freshness: text("freshness").notNull().default("uncertain"),
  freshnessReason: text("freshness_reason"),
  appearedAfter: text("appeared_after"),
  aiPolicy: text("ai_policy"),
  aiAnalysis: text("ai_analysis"),
  aiModel: text("ai_model"),
  aiReviewedAt: text("ai_reviewed_at"),
  crawlHash: text("crawl_hash"),
  firstSeenAt: text("first_seen_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("jobs_source_external_unique").on(table.sourceExternalKey),
  uniqueIndex("jobs_dedupe_unique").on(table.dedupeKey),
  uniqueIndex("jobs_canonical_url_unique").on(table.canonicalUrl),
  index("jobs_posted_at_idx").on(table.postedAt),
  index("jobs_company_idx").on(table.company),
  index("jobs_source_idx").on(table.sourceId),
]);

export const scrapeRuns = sqliteTable("scrape_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  status: text("status").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  sourcesTotal: integer("sources_total").notNull().default(0),
  sourcesSucceeded: integer("sources_succeeded").notNull().default(0),
  jobsSeen: integer("jobs_seen").notNull().default(0),
  jobsAdded: integer("jobs_added").notNull().default(0),
  jobsUpdated: integer("jobs_updated").notNull().default(0),
  jobsDeleted: integer("jobs_deleted").notNull().default(0),
  jobsQueued: integer("jobs_queued").notNull().default(0),
  aiRuleRejected: integer("ai_rule_rejected"),
  aiCacheHits: integer("ai_cache_hits"),
  aiRequests: integer("ai_requests"),
  /** Local rule rejections by reason ({ level, location, role, ... }), for the search-profile estimate. */
  ruleRejectionsJson: text("rule_rejections_json"),
  errorSummary: text("error_summary"),
}, (table) => [index("scrape_runs_started_at_idx").on(table.startedAt)]);

export const scrapeSourceProgress = sqliteTable("scrape_source_progress", {
  runId: integer("run_id").notNull().references(() => scrapeRuns.id),
  sourceId: integer("source_id").notNull(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  stage: text("stage").notNull().default("queued"),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
  updatedAt: text("updated_at").notNull(),
  jobsTotal: integer("jobs_total").notNull().default(0),
  jobsProcessed: integer("jobs_processed").notNull().default(0),
  jobsAdded: integer("jobs_added").notNull().default(0),
  jobsUpdated: integer("jobs_updated").notNull().default(0),
  jobsIgnored: integer("jobs_ignored").notNull().default(0),
  jobsQueued: integer("jobs_queued").notNull().default(0),
  error: text("error"),
  metricsJson: text("metrics_json"),
}, (table) => [uniqueIndex("scrape_source_progress_run_source_idx").on(table.runId, table.sourceId)]);

export const crawlProviderCooldowns = sqliteTable("crawl_provider_cooldowns", {
  provider: text("provider").primaryKey(),
  address: text("address").notNull(),
  retryAfter: text("retry_after"),
  retryAt: integer("retry_at").notNull(),
});

export const sourcePostings = sqliteTable("source_postings", {
  sourceId: integer("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
  postingKey: text("posting_key").notNull(),
  firstSeenAt: text("first_seen_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  lastPosition: integer("last_position").notNull(),
  firstRunId: integer("first_run_id"),
}, t => [primaryKey({ columns: [t.sourceId, t.postingKey] }), index("source_postings_seen_idx").on(t.sourceId, t.lastSeenAt)]);

export const sourceSnapshots = sqliteTable("source_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourceId: integer("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
  runId: integer("run_id").notNull().references(() => scrapeRuns.id),
  crawledAt: text("crawled_at").notNull(),
  observedCount: integer("observed_count").notNull(),
  scanComplete: integer("scan_complete").notNull(),
  status: text("status").notNull(),
}, t => [index("source_snapshots_time_idx").on(t.sourceId, t.crawledAt),
  uniqueIndex("source_snapshots_run_idx").on(t.sourceId, t.runId)]);

// Deliberately independent of jobs/sources: a saved application outlives crawl retention.
export const applications = sqliteTable("applications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  originalJobId: integer("original_job_id").notNull(),
  jobKey: text("job_key").notNull(),
  canonicalUrl: text("canonical_url").notNull(),
  applyUrl: text("apply_url"),
  company: text("company").notNull(),
  title: text("title").notNull(),
  location: text("location").notNull(),
  description: text("description").notNull(),
  sourceName: text("source_name").notNull(),
  aiAnalysis: text("ai_analysis"),
  resume: text("resume").notNull().default(""),
  // Preserve selection metadata even if the library entry is later removed.
  resumeId: integer("resume_id"),
  resumeSnapshot: text("resume_snapshot"),
  email: text("email").notNull().default(""),
  appliedAt: text("applied_at"),
  status: text("status").notNull().default("saved"),
  statusAt: text("status_at").notNull(),
  // Interview round ("一面", "终面" or custom text); only set while status is interview.
  stageDetail: text("stage_detail"),
  // "Remind me later" for the follow-up list; cleared whenever the status changes.
  followUpSnoozedUntil: text("follow_up_snoozed_until"),
  version: integer("version").notNull().default(1),
  mutationToken: text("mutation_token").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("applications_job_key_unique").on(table.jobKey),
  uniqueIndex("applications_canonical_url_unique").on(table.canonicalUrl),
  index("applications_updated_at_idx").on(table.updatedAt),
]);

export const applicationEvents = sqliteTable("application_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  applicationId: integer("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  reachedAt: text("reached_at").notNull(),
  detail: text("detail"),
  recordedAt: text("recorded_at").notNull(),
}, (table) => [index("application_events_application_idx").on(table.applicationId, table.id)]);

export const jobEvaluations = sqliteTable("job_evaluations", {
  cacheKey: text("cache_key").primaryKey(),
  decisionJson: text("decision_json").notNull(),
  model: text("model").notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
}, table => [index("job_evaluations_expiry_idx").on(table.expiresAt)]);

export const aiUsage = sqliteTable("ai_usage", {
  id: text("id").primaryKey(),
  model: text("model").notNull(),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  cachedTokens: integer("cached_tokens").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, table => [index("ai_usage_created_at_idx").on(table.createdAt)]);

export const aiDailyBudget = sqliteTable("ai_daily_budget", {
  day: text("day").primaryKey(),
  used: integer("used").notNull().default(0),
});

// Resume documents are independent of job crawling and its retention policy.
export const resumes = sqliteTable("resumes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  targetRole: text("target_role").notNull(),
  summary: text("summary").notNull().default(""),
  createdAt: text("created_at").notNull(),
  techStack: text("tech_stack").notNull().default("[]"),
  content: text("content").notNull().default(""),
  pdfKey: text("pdf_key"),
  pdfName: text("pdf_name"),
  pdfSize: integer("pdf_size"),
  version: integer("version").notNull().default(1),
  recordedAt: text("recorded_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [index("resumes_updated_at_idx").on(table.updatedAt)]);
export const aiSettings = sqliteTable("ai_settings", {
  id: integer("id").primaryKey(),
  dailyLimit: integer("daily_limit").default(DEFAULT_DAILY_AI_LIMIT),
  /** Review queued candidates only outside DeepSeek peak hours (crawling continues). */
  offPeakOnly: integer("off_peak_only", { mode: "boolean" }).notNull().default(true),
  /** Peak windows, UTC "HH:MM-HH:MM", weekdays only (JSON array). */
  peakWindows: text("peak_windows").notNull().default('["01:00-04:00","06:00-10:00"]'),
  updatedAt: text("updated_at").notNull(),
});
export const screeningSettings = sqliteTable("screening_settings", {
  id: integer("id").primaryKey(),
  coarseJson: text("coarse_json").notNull().default("{}"),
  aiPrompt: text("ai_prompt"),
  /** Crawl settings (technical switch, keywords, retention, undated limit); null = defaults. Older rows also hold the scope fields that seeded job_view_settings. */
  profileJson: text("profile_json"),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
});
export const jobDiscoveries = sqliteTable("job_discoveries", {
  identity: text("identity").primaryKey(),
  firstSeenAt: text("first_seen_at").notNull(),
});
export const jobCandidates = sqliteTable("job_candidates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourceId: integer("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
  canonicalUrl: text("canonical_url").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  contentHash: text("content_hash").notNull(),
  payloadJson: text("payload_json").notNull(),
  priority: integer("priority").notNull().default(0),
  firstSeenAt: text("first_seen_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  nextRetryAt: text("next_retry_at").notNull(),
  lastError: text("last_error"),
  claimRunId: integer("claim_run_id"),
}, table => [uniqueIndex("job_candidates_url_unique").on(table.canonicalUrl),
  uniqueIndex("job_candidates_dedupe_unique").on(table.dedupeKey),index("job_candidates_expiry_idx").on(table.expiresAt),
  index("job_candidates_ready_idx").on(table.claimRunId, table.nextRetryAt)]);

export const crawlDetails = sqliteTable("crawl_details", {
  namespace: text("namespace").notNull(),
  postingKey: text("posting_key").notNull(),
  revision: text("revision").notNull(),
  payload: text("payload").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, table => [primaryKey({ columns: [table.namespace, table.postingKey] }), index("crawl_details_expiry_idx").on(table.expiresAt)]);

// Normalized technology tags, derived from resumes.tech_stack and jobs.ai_analysis.techStack
// (src/shared/lib/tech-tags.ts). Rebuilt on write / after every sync; never edited by hand.
export const resumeTags = sqliteTable("resume_tags", {
  resumeId: integer("resume_id").notNull().references(() => resumes.id, { onDelete: "cascade" }),
  tagKey: text("tag_key").notNull(),
  label: text("label").notNull(),
}, table => [primaryKey({ columns: [table.resumeId, table.tagKey] }), index("resume_tags_tag_idx").on(table.tagKey)]);

export const jobTags = sqliteTable("job_tags", {
  jobId: integer("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  tagKey: text("tag_key").notNull(),
  label: text("label").notNull(),
}, table => [primaryKey({ columns: [table.jobId, table.tagKey] }), index("job_tags_tag_idx").on(table.tagKey)]);

// Per-user state of a job, keyed by jobs.dedupe_key so it survives re-crawls.
export const jobMarks = sqliteTable("job_marks", {
  jobKey: text("job_key").primaryKey(),
  seenAt: text("seen_at"),
  hiddenAt: text("hidden_at"),
  hiddenReason: text("hidden_reason"),
  updatedAt: text("updated_at").notNull(),
}, table => [index("job_marks_updated_idx").on(table.updatedAt)]);

/** The homepage default view (countries, levels, categories, experience, work authorization). One row. */
export const jobViewSettings = sqliteTable("job_view_settings", {
  id: integer("id").primaryKey(),
  viewJson: text("view_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Jobs a local rule rejected, kept briefly for a daily AI audit of that rule (a few per day). */
export const ruleAuditSamples = sqliteTable("rule_audit_samples", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  rule: text("rule").notNull(),
  day: text("day").notNull(),
  payloadJson: text("payload_json").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [index("rule_audit_samples_day_idx").on(table.day, table.rule)]);

/** Audit outcomes: whether the AI found a rule-rejected job to be a relevant CN/US technical job. */
export const ruleAudits = sqliteTable("rule_audits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  rule: text("rule").notNull(),
  day: text("day").notNull(),
  relevant: integer("relevant", { mode: "boolean" }).notNull(),
  title: text("title").notNull(),
  reason: text("reason"),
  createdAt: text("created_at").notNull(),
}, table => [index("rule_audits_day_idx").on(table.day, table.rule)]);
