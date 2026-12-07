CREATE TABLE `job_marks` (
	`job_key` text PRIMARY KEY NOT NULL,
	`seen_at` text,
	`hidden_at` text,
	`hidden_reason` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `job_marks_updated_idx` ON `job_marks` (`updated_at`);