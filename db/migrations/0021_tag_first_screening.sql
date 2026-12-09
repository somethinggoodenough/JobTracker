CREATE TABLE `job_view_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`view_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rule_audit_samples` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rule` text NOT NULL,
	`day` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rule_audit_samples_day_idx` ON `rule_audit_samples` (`day`,`rule`);--> statement-breakpoint
CREATE TABLE `rule_audits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rule` text NOT NULL,
	`day` text NOT NULL,
	`relevant` integer NOT NULL,
	`title` text NOT NULL,
	`reason` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rule_audits_day_idx` ON `rule_audits` (`day`,`rule`);--> statement-breakpoint
ALTER TABLE `ai_settings` ADD `off_peak_only` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `ai_settings` ADD `peak_windows` text DEFAULT '["01:00-04:00","06:00-10:00"]' NOT NULL;--> statement-breakpoint
-- The search profile's scope (countries, levels, categories) becomes the homepage default view.
-- Empty lists mean "all"; both countries or all 16 categories are stored as "all".
INSERT INTO `job_view_settings` (`id`, `view_json`, `updated_at`)
SELECT 1, json_object(
  'countries', CASE WHEN profile_json IS NULL OR json_array_length(profile_json, '$.countries') IS NULL OR json_array_length(profile_json, '$.countries') >= 2
    THEN json('[]') ELSE json(json_extract(profile_json, '$.countries')) END,
  'levels', CASE WHEN profile_json IS NULL OR json_array_length(profile_json, '$.careerLevels') IS NULL
    THEN json('["internship","new_grad","junior"]') ELSE json(json_extract(profile_json, '$.careerLevels')) END,
  'categories', CASE WHEN profile_json IS NULL OR json_array_length(profile_json, '$.categories') IS NULL OR json_array_length(profile_json, '$.categories') >= 16
    THEN json('[]') ELSE json(json_extract(profile_json, '$.categories')) END,
  'maxYears', NULL,
  'hideRestricted', json('false')
), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `screening_settings` WHERE `id` = 1;
--> statement-breakpoint
INSERT OR IGNORE INTO `job_view_settings` (`id`, `view_json`, `updated_at`)
VALUES (1, '{"countries":[],"levels":["internship","new_grad","junior"],"categories":[],"maxYears":null,"hideRestricted":false}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
