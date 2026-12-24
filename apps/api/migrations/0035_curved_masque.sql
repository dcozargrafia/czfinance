-- Hand-written: the movements a conversion replaced are JSON, at most two per transfer, and older ones name a contact.
UPDATE `transfer` SET `converted_from` = json_remove(`converted_from`, '$.movements[0].counterpartyId', '$.movements[1].counterpartyId') WHERE `converted_from` IS NOT NULL;--> statement-breakpoint
DROP TABLE `counterparty`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_expected_income` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`frequency` text NOT NULL,
	`next_on` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_expected_income`("id", "user_id", "name", "amount_cents", "currency", "frequency", "next_on", "active", "created_at") SELECT "id", "user_id", "name", "amount_cents", "currency", "frequency", "next_on", "active", "created_at" FROM `expected_income`;--> statement-breakpoint
DROP TABLE `expected_income`;--> statement-breakpoint
ALTER TABLE `__new_expected_income` RENAME TO `expected_income`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `expected_income_user_idx` ON `expected_income` (`user_id`);--> statement-breakpoint
CREATE TABLE `__new_recurring_expense` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`product_id` text,
	`cash_wallet_id` text,
	`card_id` text,
	`category_id` text NOT NULL,
	`frequency` text NOT NULL,
	`starts_on` text NOT NULL,
	`next_due_on` text NOT NULL,
	`notified_on` text,
	`push_notified_on` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cash_wallet_id`) REFERENCES `cash_wallet`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`card_id`) REFERENCES `card`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "recurring_expense_one_source" CHECK((("__new_recurring_expense"."product_id" is not null) + ("__new_recurring_expense"."cash_wallet_id" is not null) + ("__new_recurring_expense"."card_id" is not null)) = 1)
);
--> statement-breakpoint
INSERT INTO `__new_recurring_expense`("id", "user_id", "name", "amount_cents", "currency", "product_id", "cash_wallet_id", "card_id", "category_id", "frequency", "starts_on", "next_due_on", "notified_on", "push_notified_on", "active", "created_at") SELECT "id", "user_id", "name", "amount_cents", "currency", "product_id", "cash_wallet_id", "card_id", "category_id", "frequency", "starts_on", "next_due_on", "notified_on", "push_notified_on", "active", "created_at" FROM `recurring_expense`;--> statement-breakpoint
DROP TABLE `recurring_expense`;--> statement-breakpoint
ALTER TABLE `__new_recurring_expense` RENAME TO `recurring_expense`;--> statement-breakpoint
CREATE INDEX `recurring_expense_user_due_idx` ON `recurring_expense` (`user_id`,`next_due_on`);--> statement-breakpoint
CREATE INDEX `recurring_expense_category_user_idx` ON `recurring_expense` (`category_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `__new_transaction` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`product_id` text,
	`cash_wallet_id` text,
	`card_id` text,
	`primary_amount_cents` integer,
	`category_id` text NOT NULL,
	`recurring_expense_id` text,
	`recurring_transfer_id` text,
	`transfer_id` text,
	`title` text,
	`statement_title` text,
	`description` text,
	`installment_months` integer,
	`excluded` integer DEFAULT false NOT NULL,
	`occurred_at` integer NOT NULL,
	`external_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `product`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cash_wallet_id`) REFERENCES `cash_wallet`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`card_id`) REFERENCES `card`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`category_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recurring_expense_id`) REFERENCES `recurring_expense`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`recurring_transfer_id`) REFERENCES `recurring_transfer`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`transfer_id`) REFERENCES `transfer`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "transaction_one_source" CHECK((("__new_transaction"."product_id" is not null) + ("__new_transaction"."cash_wallet_id" is not null) + ("__new_transaction"."card_id" is not null)) = 1)
);
--> statement-breakpoint
INSERT INTO `__new_transaction`("id", "user_id", "type", "amount_cents", "currency", "product_id", "cash_wallet_id", "card_id", "primary_amount_cents", "category_id", "recurring_expense_id", "recurring_transfer_id", "transfer_id", "title", "statement_title", "description", "installment_months", "excluded", "occurred_at", "external_id", "created_at") SELECT "id", "user_id", "type", "amount_cents", "currency", "product_id", "cash_wallet_id", "card_id", "primary_amount_cents", "category_id", "recurring_expense_id", "recurring_transfer_id", "transfer_id", "title", "statement_title", "description", "installment_months", "excluded", "occurred_at", "external_id", "created_at" FROM `transaction`;--> statement-breakpoint
DROP TABLE `transaction`;--> statement-breakpoint
ALTER TABLE `__new_transaction` RENAME TO `transaction`;--> statement-breakpoint
CREATE INDEX `transaction_user_occurred_idx` ON `transaction` (`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `transaction_transfer_user_idx` ON `transaction` (`transfer_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `transaction_card_user_occurred_idx` ON `transaction` (`card_id`,`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `transaction_category_user_occurred_idx` ON `transaction` (`category_id`,`user_id`,`occurred_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `transaction_user_external_idx` ON `transaction` (`user_id`,`external_id`) WHERE "transaction"."external_id" is not null;