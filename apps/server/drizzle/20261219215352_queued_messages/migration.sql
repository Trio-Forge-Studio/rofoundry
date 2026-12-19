CREATE TABLE `queued_messages` (
	`id` text PRIMARY KEY,
	`threadId` text NOT NULL,
	`prompt` text NOT NULL,
	`images` text,
	`options` text NOT NULL,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_queued_messages_threadId_threads_id_fk` FOREIGN KEY (`threadId`) REFERENCES `threads`(`id`)
);
--> statement-breakpoint
CREATE INDEX `queued_messages_thread_created` ON `queued_messages` (`threadId`,`createdAt`);