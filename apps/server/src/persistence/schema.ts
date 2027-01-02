import type {
  ReasoningEffort,
  RobloxGame,
  TurnFile,
  TurnImage,
  TurnInput,
  TurnOptions,
} from "@rofoundry/contracts";
import { isNotNull } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const projects = sqliteTable("projects", {
  id: text().primaryKey(),
  name: text().notNull(),
  icon: text({ mode: "json" }).notNull().default({ kind: "automatic" }),
  defaultModel: text(),
  defaultProvider: text({ enum: ["claude", "codex"] }),
  defaultEffort: text().$type<ReasoningEffort>(),
  folder: text().notNull().unique(),
  game: text({ mode: "json" }).$type<RobloxGame>(),
  paused: integer({ mode: "boolean" }).notNull().default(false),
  createdAt: text().notNull(),
});

export const archivedPresets = sqliteTable(
  "presets",
  {
    projectId: text()
      .notNull()
      .references(() => projects.id),
    name: text().notNull(),
    settings: text({ mode: "json" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.name] })],
);

export const archivedArtwork = sqliteTable("project_artwork", {
  projectId: text()
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  kind: text().notNull(),
  image: text(),
  hidden: integer({ mode: "boolean" }).notNull().default(false),
});

export const threads = sqliteTable(
  "threads",
  {
    id: text().primaryKey(),
    parentThreadId: text().references((): AnySQLiteColumn => threads.id),
    projectId: text()
      .notNull()
      .references(() => projects.id),
    initialOptions: text("preset", { mode: "json" }).$type<TurnOptions>(),
    title: text().notNull(),
    paused: integer({ mode: "boolean" }).notNull().default(false),
    provider: text({ enum: ["claude", "codex"] })
      .notNull()
      .default("claude"),
    defaultModel: text(),
    folder: text().notNull().unique(),
    branch: text().notNull(),
    baseCommit: text().notNull(),
    /** False until a turn has installed the tools of the thread's worktree. */
    prepared: integer({ mode: "boolean" }).notNull().default(true),
    createdAt: text().notNull(),
    /** When its last turn started, or ended once it did. */
    activeAt: text(),
    /** How its last turn ended, until the user sees it. */
    unseen: text({ enum: ["done", "failed"] }),
  },
  (table) => [index("threads_project_created").on(table.projectId, table.createdAt)],
);

export const turns = sqliteTable(
  "turns",
  {
    id: text().primaryKey(),
    threadId: text()
      .notNull()
      .references(() => threads.id),
    prompt: text().notNull(),
    images: text({ mode: "json" }).$type<ReadonlyArray<TurnImage>>(),
    files: text({ mode: "json" }).$type<ReadonlyArray<TurnFile>>(),
    senderThreadId: text().references(() => threads.id),
    taskState: text({ enum: ["waiting", "finished"] }),
    options: text({ mode: "json" }).$type<TurnOptions>(),
    createdAt: text().notNull(),
    sessionId: text(),
    restart: text({ enum: ["pending", "delegated"] }),
    restartOf: text().references((): AnySQLiteColumn => turns.id),
    result: text(),
  },
  (table) => [
    index("turns_thread_created").on(table.threadId, table.createdAt),
    // Without it, deleting a thread reads every turn to find the ones it sent.
    index("turns_sender").on(table.senderThreadId),
    uniqueIndex("turns_restart_source").on(table.restartOf).where(isNotNull(table.restartOf)),
    uniqueIndex("turns_pending_restart").on(table.threadId).where(isNotNull(table.restart)),
  ],
);

export const queuedMessages = sqliteTable(
  "queued_messages",
  {
    id: text().primaryKey(),
    threadId: text()
      .notNull()
      .references(() => threads.id),
    prompt: text().notNull(),
    /** The message's images, already stored with the thread. */
    images: text({ mode: "json" }).$type<ReadonlyArray<TurnImage>>(),
    /** The files and folders the message points to, already checked. */
    files: text({ mode: "json" }).$type<ReadonlyArray<TurnFile>>(),
    options: text({ mode: "json" })
      .notNull()
      .$type<Omit<TurnInput, "prompt" | "images" | "files">>(),
    createdAt: text().notNull(),
  },
  (table) => [index("queued_messages_thread_created").on(table.threadId, table.createdAt)],
);

export const publications = sqliteTable(
  "publications",
  {
    id: text().primaryKey(),
    projectId: text()
      .notNull()
      .references(() => projects.id),
    threadId: text()
      .notNull()
      .references(() => threads.id),
    commit: text().notNull(),
    target: text({ enum: ["staging", "live"] })
      .notNull()
      .default("staging"),
    stagedId: text(),
    artifactSha256: text(),
    universeId: text().notNull(),
    placeId: text().notNull(),
    acceptedBy: text().notNull(),
    acceptedAt: text().notNull(),
    version: integer().notNull(),
  },
  (table) => [
    index("publications_thread_accepted").on(table.threadId, table.acceptedAt),
    index("publications_project_accepted").on(table.projectId, table.acceptedAt),
  ],
);
