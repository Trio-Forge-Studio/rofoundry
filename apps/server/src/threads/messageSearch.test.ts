import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";

import * as Database from "../persistence/Database.ts";
import { projects, threads, turns } from "../persistence/schema.ts";
import { searchMessages } from "./messageSearch.ts";

const database = Database.layer({
  filename: ":memory:",
  migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
});
const game = ProjectId.make("game");
const reply = (text: string) => ({ kind: "assistant", text });
const addThread = Effect.fnUntraced(function* (id: string, projectId = "game") {
  const db = yield* Database.Database;
  yield* db
    .insert(projects)
    .values({ id: projectId, name: projectId, folder: projectId, createdAt: "0" })
    .onConflictDoNothing();
  yield* db.insert(threads).values({
    id,
    projectId,
    title: "Thread",
    folder: id,
    branch: "branch",
    baseCommit: "base",
    createdAt: "0",
  });
});
const addTurn = Effect.fnUntraced(function* (
  threadId: string,
  createdAt: number,
  prompt: string,
  result: ReadonlyArray<object> | string | null = [],
) {
  const db = yield* Database.Database;
  yield* db.insert(turns).values({
    id: randomUUID(),
    threadId,
    prompt,
    createdAt: String(createdAt),
    result: typeof result === "object" && result ? JSON.stringify(result) : result,
  });
});
const search = (query: string) =>
  SqliteClient.SqliteClient.use((sqlite) => searchMessages(sqlite, game, query));
/** More replies than one slice reads, so that a search is still running after its first yields. */
const addLongThread = Effect.fnUntraced(function* (id: string) {
  yield* addThread(id);
  for (let i = 0; i < 40; i++)
    yield* addTurn(id, i, "go on", [{ kind: "tool", text: "log ".repeat(32_000) }]);
});

it.effect("finds replies whose stored JSON differs from the text", () =>
  Effect.gen(function* () {
    yield* addThread("a");
    const text = 'Say "hi"\\n from C:\\Games\n\tthen\u0001 100%_done É 日本 😀 {"kind":1}';
    yield* addTurn("a", 1, "start", [{ kind: "tool", text: "hidden" }, reply(text)]);
    const ids = (query: string) => Effect.map(search(query), (hits) => hits.map(({ id }) => id));
    for (const query of [
      text,
      'SAY "HI"',
      '"',
      "\\",
      "\\n",
      "games\n\t",
      "\u0001",
      "0%_d",
      "É 日本 😀",
      '{"KIND":1}',
    ])
      assert.deepStrictEqual(yield* ids(query), ["a"], query);
    // Wildcards are plain text, only ASCII letters fold, and tools and JSON keys are not messages.
    for (const query of ["s%y", "s_y", "é", "hidden", "assistant", '\\"', "\\u0001"])
      assert.deepStrictEqual(yield* ids(query), [], query);
  }).pipe(Effect.provide(database)),
);

it.effect("shows a thread's first matching prompt, or else its first matching reply", () =>
  Effect.gen(function* () {
    for (const id of ["c", "b", "a", "none"]) yield* addThread(id);
    yield* addThread("elsewhere", "other");
    yield* addTurn("elsewhere", 1, "blue");
    // Stored out of order: the time decides, then the order of arrival.
    yield* addTurn("a", 3, "blue prompt, later");
    yield* addTurn("a", 2, "blue prompt");
    yield* addTurn("a", 1, "start", [reply("blue reply")]);
    yield* addTurn("b", 2, "start", [reply("blue third")]);
    yield* addTurn("b", 1, "start", [reply("red"), reply("blue first"), reply("blue second")]);
    yield* addTurn("c", 1, "start", "not JSON, blue");
    yield* addTurn("c", 1, "start", null);
    yield* addTurn("c", 1, "start", [reply("-".repeat(40) + "blue" + "-".repeat(200))]);
    assert.deepStrictEqual(yield* search("blue"), [
      { id: "a", snippet: "blue prompt" },
      { id: "b", snippet: "blue first" },
      { id: "c", snippet: "…" + "-".repeat(18) + "blue" + "-".repeat(90) },
    ]);
  }).pipe(Effect.provide(database)),
);

it.effect("lets other work run during a search and stops when interrupted", () =>
  Effect.gen(function* () {
    yield* addLongThread("a");
    const running = yield* Effect.forkChild(search("missing"));
    for (let i = 0; i < 3; i++) yield* Effect.yieldNow;
    yield* Fiber.interrupt(running);
    assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(running)));
  }).pipe(Effect.provide(database)),
);

it.effect("leaves out a turn that is replaced by another project's during the search", () =>
  Effect.gen(function* () {
    const sqlite = yield* SqliteClient.SqliteClient;
    yield* addLongThread("a");
    yield* addThread("b", "other");
    const last = sqlite<{ row: number }>`SELECT max(rowid) AS row FROM turns`;
    const before = yield* last;
    const running = yield* Effect.forkChild(search("secret"));
    for (let i = 0; i < 3; i++) yield* Effect.yieldNow;
    yield* sqlite`DELETE FROM turns WHERE rowid = ${before[0]!.row}`;
    yield* addTurn("b", 1, "secret", [reply("secret")]);
    assert.deepStrictEqual(yield* last, before);
    assert.deepStrictEqual(yield* Fiber.join(running), []);
  }).pipe(Effect.provide(database)),
);
