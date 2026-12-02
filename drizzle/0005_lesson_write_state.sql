ALTER TABLE `lessons` ADD `write_state` text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE `lessons` ADD `write_error` text;--> statement-breakpoint
ALTER TABLE `lessons` ADD `write_draft` text;