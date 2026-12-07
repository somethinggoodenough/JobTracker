CREATE TABLE `job_tags` (
	`job_id` integer NOT NULL,
	`tag_key` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`job_id`, `tag_key`),
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `job_tags_tag_idx` ON `job_tags` (`tag_key`);--> statement-breakpoint
CREATE TABLE `resume_tags` (
	`resume_id` integer NOT NULL,
	`tag_key` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`resume_id`, `tag_key`),
	FOREIGN KEY (`resume_id`) REFERENCES `resumes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `resume_tags_tag_idx` ON `resume_tags` (`tag_key`);