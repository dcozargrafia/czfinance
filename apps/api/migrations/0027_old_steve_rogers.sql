ALTER TABLE `bank_sync_row` ADD `transfer_id` text REFERENCES transfer(id) ON DELETE set null;
