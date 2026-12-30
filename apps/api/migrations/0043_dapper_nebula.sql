ALTER TABLE `transfer` ADD `bank_lines` text;--> statement-breakpoint
UPDATE `transfer` SET `bank_lines` = (
  SELECT json_group_array(json_object(
    'side', CASE `row`.`type` WHEN 'expense' THEN 'from' ELSE 'to' END,
    'day', `row`.`booked_on`,
    'amountCents', `row`.`amount_cents`,
    'title', `row`.`title`,
    'description', `row`.`description`,
    'hasBankId', json('true'),
    'booked', json('true')
  )) FROM `bank_sync_row` AS `row`
  WHERE `row`.`transfer_id` = `transfer`.`id` AND `row`.`user_id` = `transfer`.`user_id`
)
WHERE EXISTS (
  SELECT 1 FROM `bank_sync_row` AS `row`
  WHERE `row`.`transfer_id` = `transfer`.`id` AND `row`.`user_id` = `transfer`.`user_id`
);
