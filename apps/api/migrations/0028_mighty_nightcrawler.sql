CREATE TABLE `recurring_transfer` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`from_product_id` text,
	`from_cash_wallet_id` text,
	`to_product_id` text,
	`to_cash_wallet_id` text,
	`frequency` text NOT NULL,
	`starts_on` text NOT NULL,
	`next_due_on` text NOT NULL,
	`notified_on` text,
	`active` integer DEFAULT true NOT NULL,
	`converted_from_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`from_cash_wallet_id`) REFERENCES `cash_wallet`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_cash_wallet_id`) REFERENCES `cash_wallet`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`converted_from_id`) REFERENCES `recurring_expense`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "recurring_transfer_one_origin" CHECK((("recurring_transfer"."from_product_id" is not null) + ("recurring_transfer"."from_cash_wallet_id" is not null)) = 1),
	CONSTRAINT "recurring_transfer_one_destination" CHECK((("recurring_transfer"."to_product_id" is not null) + ("recurring_transfer"."to_cash_wallet_id" is not null)) = 1)
);
--> statement-breakpoint
CREATE INDEX `recurring_transfer_user_due_idx` ON `recurring_transfer` (`user_id`,`next_due_on`);--> statement-breakpoint
ALTER TABLE `transaction` ADD `recurring_transfer_id` text REFERENCES recurring_transfer(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `transfer` ADD `recurring_transfer_id` text REFERENCES recurring_transfer(id) ON DELETE set null;