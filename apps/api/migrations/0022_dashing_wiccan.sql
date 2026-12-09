CREATE TABLE `bank_account_link` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`identification_hash` text NOT NULL,
	`eb_account_uid` text NOT NULL,
	`display_name` text,
	`currency` text NOT NULL,
	`iban_last4` text,
	`product_id` text,
	`synced_through` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `bank_connection`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_account_link_identity_idx` ON `bank_account_link` (`user_id`,`identification_hash`);--> statement-breakpoint
CREATE INDEX `bank_account_link_connection_idx` ON `bank_account_link` (`connection_id`);--> statement-breakpoint
CREATE TABLE `bank_connection` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`aspsp_name` text NOT NULL,
	`aspsp_country` text NOT NULL,
	`session_id` text,
	`valid_until` integer,
	`status` text NOT NULL,
	`auth_state` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bank_connection_user_status_idx` ON `bank_connection` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `bank_connection_auth_state_idx` ON `bank_connection` (`auth_state`);