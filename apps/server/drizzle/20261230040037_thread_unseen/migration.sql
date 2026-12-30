ALTER TABLE `threads` ADD `activeAt` text;--> statement-breakpoint
ALTER TABLE `threads` ADD `unseen` text;--> statement-breakpoint
UPDATE `threads` SET `activeAt` = (SELECT max(`createdAt`) FROM `turns` WHERE `turns`.`threadId` = `threads`.`id`);
