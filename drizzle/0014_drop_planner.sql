-- Planner was removed from the product (069d53b). Children before parents so no
-- foreign key ever points at a dropped table.
DROP TABLE IF EXISTS `planner_cards`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_entries`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_tasks`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_milestones`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_projects`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_goals`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_days`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_reviews`;--> statement-breakpoint
DROP TABLE IF EXISTS `planner_settings`;