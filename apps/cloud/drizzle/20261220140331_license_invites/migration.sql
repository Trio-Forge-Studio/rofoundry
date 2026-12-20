CREATE TABLE `admin` (
	`userId` text PRIMARY KEY,
	`createdAt` integer NOT NULL,
	CONSTRAINT `fk_admin_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE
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
CREATE INDEX `licenseInvite_email` ON `licenseInvite` (`email`,`status`);