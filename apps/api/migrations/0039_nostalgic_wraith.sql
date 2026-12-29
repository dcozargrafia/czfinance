ALTER TABLE `transfer` ADD `bank_charge_ids` text;--> statement-breakpoint
UPDATE `transfer` SET `bank_charge_ids` = (
  SELECT json_group_array(`row`.`external_id`) FROM `bank_sync_row` AS `row`
  WHERE `row`.`transfer_id` = `transfer`.`id` AND `row`.`user_id` = `transfer`.`user_id`
)
WHERE EXISTS (
  SELECT 1 FROM `bank_sync_row` AS `row`
  WHERE `row`.`transfer_id` = `transfer`.`id` AND `row`.`user_id` = `transfer`.`user_id`
);
