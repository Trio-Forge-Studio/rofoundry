CREATE TABLE `adminNote` (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`authorId` text,
	`text` text NOT NULL,
	`createdAt` integer NOT NULL,
	CONSTRAINT `fk_adminNote_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_adminNote_authorId_user_id_fk` FOREIGN KEY (`authorId`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `licenseInvite` (
	`id` text PRIMARY KEY,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	`email` text NOT NULL,
	`tokenHash` text NOT NULL UNIQUE,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`invitedBy` text,
	`userId` text,
	`expiresAt` integer NOT NULL,
	`acceptedAt` integer,
	CONSTRAINT `fk_licenseInvite_invitedBy_user_id_fk` FOREIGN KEY (`invitedBy`) REFERENCES `user`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_licenseInvite_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
ALTER TABLE `session` ADD `impersonatedBy` text;--> statement-breakpoint
ALTER TABLE `user` ADD `role` text;--> statement-breakpoint
ALTER TABLE `user` ADD `banned` integer DEFAULT false;--> statement-breakpoint
ALTER TABLE `user` ADD `banReason` text;--> statement-breakpoint
ALTER TABLE `user` ADD `banExpires` integer;--> statement-breakpoint
CREATE INDEX `adminNote_user` ON `adminNote` (`userId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `licenseInvite_email` ON `licenseInvite` (`email`,`status`);