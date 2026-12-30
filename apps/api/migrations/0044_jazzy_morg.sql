ALTER TABLE `expected_income` ADD `settled_on` text;--> statement-breakpoint
ALTER TABLE `transaction` ADD `expected_income_id` text REFERENCES expected_income(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `transaction_expected_income_idx` ON `transaction` (`expected_income_id`,`paid_due_on`) WHERE "transaction"."expected_income_id" is not null;--> statement-breakpoint
-- Until now nobody was asked whether an expected income arrived, so what fell before today is taken as
-- answered: every old payday would wait as late otherwise (#247).
UPDATE `expected_income` SET `settled_on` = date('now', '-1 day');
