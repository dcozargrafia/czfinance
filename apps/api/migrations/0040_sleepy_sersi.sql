CREATE TABLE `card_payment_notice` (
	`user_id` text NOT NULL,
	`card_id` text NOT NULL,
	`due_on` text NOT NULL,
	`by_webhook` integer DEFAULT false NOT NULL,
	`by_push` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`card_id`, `due_on`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`card_id`) REFERENCES `card`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `card_payment_notice_user_idx` ON `card_payment_notice` (`user_id`);