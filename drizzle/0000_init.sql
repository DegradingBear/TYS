CREATE TABLE `chat_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`chat_id` text NOT NULL,
	`seq` integer NOT NULL,
	`role` text NOT NULL,
	`content` text NOT NULL,
	`provider` text,
	`model` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "chat_messages_role_check" CHECK(role IN ('user', 'assistant'))
);
--> statement-breakpoint
CREATE INDEX `chat_messages_chat_seq_idx` ON `chat_messages` (`chat_id`,`seq`);--> statement-breakpoint
CREATE TABLE `chats` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`claude_session_id` text,
	`claude_session_messages` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chats_lesson_idx` ON `chats` (`lesson_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `goal_materials` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`text_content` text,
	`file_path` text,
	`mime_type` text,
	`size_bytes` integer,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "goal_materials_kind_check" CHECK(kind IN ('text', 'file')),
	CONSTRAINT "goal_materials_content_check" CHECK((kind = 'text' AND text_content IS NOT NULL) OR (kind = 'file' AND file_path IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `goal_materials_goal_idx` ON `goal_materials` (`goal_id`,`position`);--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "goals_status_check" CHECK(status IN ('active', 'completed', 'archived'))
);
--> statement-breakpoint
CREATE INDEX `goals_status_idx` ON `goals` (`status`);--> statement-breakpoint
CREATE TABLE `learner_profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`content_markdown` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "learner_profile_singleton_check" CHECK(id = 1)
);
--> statement-breakpoint
CREATE TABLE `lessons` (
	`id` text PRIMARY KEY NOT NULL,
	`goal_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`objective` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`content_markdown` text,
	`generated_with` text,
	`generated_at` integer,
	`progress` text DEFAULT 'not_started' NOT NULL,
	`last_opened_at` integer,
	`time_spent_seconds` integer DEFAULT 0 NOT NULL,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "lessons_status_check" CHECK(status IN ('planned', 'ready')),
	CONSTRAINT "lessons_progress_check" CHECK(progress IN ('not_started', 'in_progress', 'completed')),
	CONSTRAINT "lessons_ready_has_content_check" CHECK(status <> 'ready' OR content_markdown IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `lessons_goal_position_idx` ON `lessons` (`goal_id`,`position`);