import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Database from "../persistence/Database.ts";
import { projects, threads } from "../persistence/schema.ts";
import { checkSeparate, eraseProject } from "./DeleteProject.ts";
import { ProjectStore } from "./ProjectStore.ts";

const layer = ProjectStore.layer.pipe(
  Layer.provideMerge(
    Database.layer({
      filename: ":memory:",
      migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
    }),
  ),
);

/** A registered project on disk with two worktree folders. */
const fixture = Effect.gen(function* () {
  const root = yield* Effect.acquireRelease(
    Effect.promise(async () => mkdtemp(join(await realpath(tmpdir()), "delete-"))),
    (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true, maxRetries: 10 })),
  );
  const home = join(root, "data");
  const folder = join(root, "Game");
  const id = ProjectId.make(randomUUID());
  const ids = [ThreadId.make(randomUUID()), ThreadId.make(randomUUID())];
  const worktrees = ids.map((thread) => join(home, "worktrees", thread));
  yield* Effect.promise(async () => {
    await mkdir(join(folder, ".git"), { recursive: true });
    await writeFile(join(folder, ".git", "rofoundry-id"), id);
    await writeFile(join(folder, "game.txt"), "game");
    await Promise.all(worktrees.map((path) => mkdir(join(path, "src"), { recursive: true })));
  });
  const db = yield* Database.Database;
  yield* db.insert(projects).values({ id, name: "Game", folder, createdAt: "0" });
  yield* db.insert(threads).values(
    ids.map((thread, index) => ({
      id: thread,
      projectId: id,
      title: "Thread",
      folder: worktrees[index]!,
      branch: thread,
      baseCommit: "base",
      createdAt: "0",
    })),
  );
  const store = yield* ProjectStore;
  const [project] = yield* store.list;
  assert.isOk(project);
  return { root, home, project, ids, worktrees, erase: eraseProject(home, project, ids), store };
});

it.live.runIf(process.platform === "win32")(
  "a worktree in use keeps the whole project, and deleting it later works",
  () =>
    Effect.gen(function* () {
      const { root, home, project, worktrees, erase, store } = yield* fixture;
      const program = spawn(
        process.execPath,
        ["-e", "console.log(1); setInterval(() => {}, 1000)"],
        {
          cwd: join(worktrees[1]!, "src"),
          windowsHide: true,
        },
      );
      yield* Effect.addFinalizer(() => Effect.sync(() => program.kill()));
      yield* Effect.promise(() => once(program.stdout, "data"));

      const error = yield* Effect.flip(erase);
      assert.include(error.message, worktrees[1]!);
      for (const path of [join(project.folder, "game.txt"), ...worktrees])
        assert.isTrue(existsSync(path), path);
      assert.sameMembers(yield* Effect.promise(() => readdir(root)), ["Game", "data"]);
      assert.lengthOf(yield* store.list, 1);

      const closed = once(program, "exit");
      program.kill();
      yield* Effect.promise(() => closed);
      yield* erase;
      assert.deepEqual(yield* Effect.promise(() => readdir(root)), ["data"]);
      assert.isEmpty(yield* Effect.promise(() => readdir(join(home, "worktrees"))));
      assert.isEmpty(yield* store.list);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  30_000,
);

it.live("deleting again finishes a deletion that stopped halfway", () =>
  Effect.gen(function* () {
    const { root, home, project, ids, worktrees, erase, store } = yield* fixture;
    // The hub stopped after it moved the folders aside, with one of them already deleted.
    yield* Effect.promise(async () => {
      await rename(project.folder, join(root, ".rofoundry-deleted-" + project.id));
      await rename(worktrees[0]!, join(home, "worktrees", ".rofoundry-deleted-" + ids[0]));
      await rm(worktrees[1]!, { recursive: true });
    });
    yield* erase;
    assert.deepEqual(yield* Effect.promise(() => readdir(root)), ["data"]);
    assert.isEmpty(yield* Effect.promise(() => readdir(join(home, "worktrees"))));
    assert.isEmpty(yield* store.list);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.live("keeps a folder that belongs to another game now", () =>
  Effect.gen(function* () {
    const { project, worktrees, erase, store } = yield* fixture;
    yield* Effect.promise(() =>
      writeFile(join(project.folder, ".git", "rofoundry-id"), randomUUID()),
    );
    yield* erase;
    assert.isTrue(existsSync(join(project.folder, "game.txt")));
    for (const path of worktrees) assert.isFalse(existsSync(path));
    assert.isEmpty(yield* store.list);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("refuses a folder that also holds another project or the hub's data", () =>
  Effect.gen(function* () {
    const { root, home, project } = yield* fixture;
    const other = (folder: string) => ({
      ...project,
      id: ProjectId.make(randomUUID()),
      name: "Other",
      folder,
    });
    const nested = other(join(project.folder, "games", "Other"));
    const sibling = other(project.folder + " 2");
    const check = (target: typeof project) =>
      checkSeparate(home, target, [project, nested, sibling]);
    assert.include((yield* Effect.flip(check(project))).message, "Other");
    yield* check(nested);
    yield* checkSeparate(home, project, [project, sibling]);
    assert.include((yield* Effect.flip(check({ ...sibling, folder: root }))).message, "Game");
    const holder = { ...project, folder: root };
    assert.include((yield* Effect.flip(checkSeparate(home, holder, [holder]))).message, "own data");
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
