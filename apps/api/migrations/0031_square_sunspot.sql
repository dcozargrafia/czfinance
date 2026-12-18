CREATE TABLE `subscription_dismissal` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_dismissal_user_key_idx` ON `subscription_dismissal` (`user_id`,`key`);--> statement-breakpoint
CREATE INDEX `subscription_dismissal_user_idx` ON `subscription_dismissal` (`user_id`);