CREATE TABLE `concept_prereqs` (
	`concept_id` text NOT NULL,
	`prereq_id` text NOT NULL,
	PRIMARY KEY(`concept_id`, `prereq_id`),
	FOREIGN KEY (`concept_id`) REFERENCES `concepts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prereq_id`) REFERENCES `concepts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "concept_prereqs_no_self_check" CHECK(concept_id <> prereq_id)
);
--> statement-breakpoint
CREATE INDEX `concept_prereqs_prereq_idx` ON `concept_prereqs` (`prereq_id`);--> statement-breakpoint
CREATE TABLE `concepts` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`title` text NOT NULL,
	`why` text DEFAULT '' NOT NULL,
	`is_target` integer DEFAULT false NOT NULL,
	`known` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `concepts_goal_idx` ON `concepts` (`goal_id`);--> statement-breakpoint
CREATE TABLE `lesson_feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lesson_feedback_lesson_idx` ON `lesson_feedback` (`lesson_id`);--> statement-breakpoint
CREATE TABLE `plan_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`seq` integer NOT NULL,
	`role` text NOT NULL,
	`kind` text DEFAULT 'text' NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`data` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "plan_messages_role_check" CHECK(role IN ('user', 'assistant')),
	CONSTRAINT "plan_messages_kind_check" CHECK(kind IN ('text', 'activity', 'spectrum', 'choice', 'plan'))
);
--> statement-breakpoint
CREATE INDEX `plan_messages_goal_seq_idx` ON `plan_messages` (`goal_id`,`seq`);--> statement-breakpoint
ALTER TABLE `goals` ADD `plan_status` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `plan_draft` text;--> statement-breakpoint
ALTER TABLE `lessons` ADD `spec` text;