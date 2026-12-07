ALTER TABLE `sources` ADD `paused` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` ADD `paused_at` text;