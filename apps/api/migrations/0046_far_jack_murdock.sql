DROP TABLE `webhook`;--> statement-breakpoint
ALTER TABLE `recurring_expense` DROP COLUMN `notified_on`;--> statement-breakpoint
ALTER TABLE `recurring_transfer` DROP COLUMN `notified_on`;--> statement-breakpoint
-- Written by hand: from here on the row itself says the date was pushed, so one that only a webhook announced goes.
DELETE FROM `card_payment_notice` WHERE `by_push` = 0;--> statement-breakpoint
ALTER TABLE `card_payment_notice` DROP COLUMN `by_webhook`;--> statement-breakpoint
ALTER TABLE `card_payment_notice` DROP COLUMN `by_push`;
