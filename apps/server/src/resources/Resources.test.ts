import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as Database from "../persistence/Database.ts";
import { projects, threads } from "../persistence/schema.ts";
import { make } from "./Resources.ts";
import { adopt, applyPreset } from "./Workload.ts";

const database = Database.layer({
  filename: ":memory:",
  migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
});
const profile = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "resources-"))),
  (home) =>
    Effect.andThen(
      applyPreset("automatic"),
      Effect.promise(() => rm(home, { recursive: true, force: true })),
    ),
);

it.effect("keeps the preset across a restart, and starts on Automatic without a valid one", () =>
  Effect.gen(function* () {
    const home = yield* profile;
    const open = make(home, () => new Map());
    const first = yield* open;
    assert.strictEqual(yield* first.preset, "automatic");
    yield* first.setPreset("economy");
    assert.strictEqual(yield* (yield* open).preset, "economy");
    yield* Effect.promise(() => writeFile(join(home, "resource-preset"), "turbo"));
    assert.strictEqual(yield* (yield* open).preset, "automatic");
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.live(
  "shows what each thread uses, and leaves out the threads that do nothing",
  () =>
    Effect.gen(function* () {
      const db = yield* Database.Database;
      yield* db
        .insert(projects)
        .values({ id: "game", name: "Game", folder: "game", createdAt: "0" });
      for (const id of ["busy", "idle"])
        yield* db.insert(threads).values({
          id: randomUUID(),
          projectId: "game",
          title: id,
          folder: "worktree-" + id,
          branch: id,
          baseCommit: "base",
          createdAt: "0",
        });
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          adopt(spawn(process.execPath, ["-e", "for (;;);"], { stdio: "ignore" }), "worktree-busy"),
        ),
        (child) =>
          Effect.promise(async () => {
            child.kill("SIGKILL");
            await once(child, "exit");
          }),
      );
      const { watch } = yield* make(yield* profile, () => new Map());
      // The busy process has a low priority, so on a loaded computer the first samples can be 0.
      const ran = watch.pipe(Stream.filter((state) => state.threads.some(({ cpu }) => cpu > 0)));
      const state = Option.getOrThrow(yield* Stream.runHead(ran));
      assert.deepEqual(
        state.threads.map(({ title }) => title),
        ["busy"],
      );
      assert.isAbove(state.threads[0]!.cpu, 0);
      assert.isAbove(state.threads[0]!.memoryBytes, 0);
      assert.isAtMost(state.computer.memoryBytes, state.computer.totalBytes);
    }).pipe(Effect.scoped, Effect.provide(database)),
  30_000,
);
