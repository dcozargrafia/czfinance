ALTER TABLE `recurring_expense` ADD `skipped_on` text;--> statement-breakpoint
ALTER TABLE `recurring_transfer` ADD `skipped_on` text;--> statement-breakpoint
ALTER TABLE `transaction` ADD `paid_due_on` text;--> statement-breakpoint
ALTER TABLE `transfer` ADD `paid_due_on` text;