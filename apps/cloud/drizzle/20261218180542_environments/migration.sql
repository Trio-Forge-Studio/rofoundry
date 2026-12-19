CREATE TABLE `environment` (
	`sessionId` text PRIMARY KEY,
	`userId` text NOT NULL,
	`createdAt` integer NOT NULL,
	`lastSeenAt` integer NOT NULL,
	CONSTRAINT `fk_environment_sessionId_session_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `session`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_environment_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `environment_user` ON `environment` (`userId`,`lastSeenAt`);