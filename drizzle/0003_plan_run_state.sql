ALTER TABLE `goals` ADD `plan_run_state` text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `plan_run_error` text;