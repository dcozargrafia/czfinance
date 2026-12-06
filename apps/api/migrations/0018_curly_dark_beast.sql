CREATE INDEX `bank_user_created_idx` ON `bank` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `bank_account_user_created_idx` ON `bank_account` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `card_user_created_idx` ON `card` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `cash_wallet_user_created_idx` ON `cash_wallet` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `product_user_created_idx` ON `product` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `counterparty_user_name_idx` ON `counterparty` (`user_id`,`name`);--> statement-breakpoint
CREATE INDEX `document_user_created_id_idx` ON `document` (`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `recurring_expense_category_user_idx` ON `recurring_expense` (`category_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `transaction_counterparty_user_occurred_idx` ON `transaction` (`counterparty_id`,`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `transaction_transfer_user_idx` ON `transaction` (`transfer_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `transaction_card_user_occurred_idx` ON `transaction` (`card_id`,`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `transaction_category_user_occurred_idx` ON `transaction` (`category_id`,`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `transfer_user_to_card_currency_received_idx` ON `transfer` (`user_id`,`to_card_id`,`received_currency`,`received_at`);--> statement-breakpoint
CREATE INDEX `transfer_user_in_transit_sent_idx` ON `transfer` (`user_id`,`sent_at`) WHERE "transfer"."received_at" is null;