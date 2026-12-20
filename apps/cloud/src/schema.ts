import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const timestamp = () => integer({ mode: "timestamp_ms" });
const record = () => ({
  id: text().primaryKey(),
  createdAt: timestamp().notNull(),
  updatedAt: timestamp().notNull(),
});

export const user = sqliteTable("user", {
  ...record(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: integer({ mode: "boolean" }).notNull().default(false),
  image: text(),
  // Better Auth's admin plugin. `role` holds comma-separated roles, see src/roles.ts.
  role: text(),
  banned: integer({ mode: "boolean" }).default(false),
  banReason: text(),
  banExpires: timestamp(),
});

const userId = () =>
  text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const session = sqliteTable(
  "session",
  {
    ...record(),
    userId: userId(),
    token: text().notNull().unique(),
    expiresAt: timestamp().notNull(),
    ipAddress: text(),
    userAgent: text(),
    // The admin who signed in as this account, for a session the admin plugin made.
    impersonatedBy: text(),
  },
  (t) => [index("session_user").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    ...record(),
    userId: userId(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp(),
    refreshTokenExpiresAt: timestamp(),
    scope: text(),
    password: text(),
  },
  (t) => [index("account_user").on(t.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    ...record(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp().notNull(),
  },
  (t) => [index("verification_identifier").on(t.identifier)],
);

// One row per Checkout. `status` mirrors the payment in Stripe: pending, active or revoked.
export const entitlement = sqliteTable(
  "entitlement",
  {
    ...record(),
    userId: userId(),
    product: text().notNull(),
    status: text({ enum: ["pending", "active", "revoked"] }).notNull(),
    checkoutSessionId: text().unique(),
    paymentIntentId: text().unique(),
    // Copied from the payment when Stripe reports it, so the account page calls no Stripe API.
    amount: integer(),
    currency: text(),
    receiptUrl: text(),
  },
  (t) => [index("entitlement_user").on(t.userId, t.status)],
);

// One row per machine that holds the license: a desktop session that asked for a token.
// Signing out deletes the session, and the row goes with it.
export const environment = sqliteTable(
  "environment",
  {
    sessionId: text()
      .primaryKey()
      .references(() => session.id, { onDelete: "cascade" }),
    userId: userId(),
    createdAt: timestamp().notNull(),
    lastSeenAt: timestamp().notNull(),
  },
  (t) => [index("environment_user").on(t.userId, t.lastSeenAt)],
);

export const stripeEvent = sqliteTable("stripeEvent", {
  id: text().primaryKey(),
  type: text().notNull(),
  createdAt: timestamp().notNull(),
});

export const deviceCode = sqliteTable("deviceCode", {
  id: text().primaryKey(),
  deviceCode: text().notNull().unique(),
  userCode: text().notNull().unique(),
  userId: text(),
  expiresAt: timestamp().notNull(),
  status: text().notNull(),
  lastPolledAt: timestamp(),
  pollingInterval: integer(),
  clientId: text(),
  scope: text(),
});

// A license an admin offers by email. `kind` says whether the address had an account when the
// email went out. The link holds a token, and the row keeps only its SHA-256. Accepting it adds an
// entitlement with the invitation's id.
export const licenseInvite = sqliteTable(
  "licenseInvite",
  {
    ...record(),
    email: text().notNull(),
    tokenHash: text().notNull().unique(),
    kind: text({ enum: ["invite", "grant"] }).notNull(),
    status: text({ enum: ["pending", "accepted", "revoked"] }).notNull(),
    invitedBy: text().references(() => user.id, { onDelete: "set null" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp().notNull(),
    acceptedAt: timestamp(),
  },
  (t) => [index("licenseInvite_email").on(t.email, t.status)],
);

// What an admin wrote about an account on the admin page. Only admins read them.
export const adminNote = sqliteTable(
  "adminNote",
  {
    id: text().primaryKey(),
    userId: userId(),
    authorId: text().references(() => user.id, { onDelete: "set null" }),
    text: text().notNull(),
    createdAt: timestamp().notNull(),
  },
  (t) => [index("adminNote_user").on(t.userId, t.createdAt)],
);
