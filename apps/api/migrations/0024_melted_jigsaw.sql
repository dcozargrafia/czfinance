CREATE TABLE `bank_sync_row` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`link_id` text NOT NULL,
	`external_id` text NOT NULL,
	`type` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`booked_on` text NOT NULL,
	`title` text,
	`description` text,
	`status` text NOT NULL,
	`transaction_id` text,
	`pair_row_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`link_id`) REFERENCES `bank_account_link`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transaction`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`pair_row_id`) REFERENCES `bank_sync_row`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_sync_row_movement_idx` ON `bank_sync_row` (`user_id`,`link_id`,`external_id`);