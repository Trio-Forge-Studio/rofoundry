import * as Path from "node:path";
import { execFileSync } from "node:child_process";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, it } from "@effect/vitest";
import { ProjectError } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as Database from "../persistence/Database.ts";
import { available, openFolder } from "./OpenProject.ts";
import { create } from "./CreateProject.ts";
import { ProjectStore } from "./ProjectStore.ts";

const services = ProjectStore.layer.pipe(
  Layer.provideMerge(
    Database.layer({
      filename: ":memory:",
      migrationsFolder: Path.resolve(import.meta.dirname, "../../drizzle"),
    }),
  ),
  Layer.merge(NodeFileSystem.layer),
);

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const parentFolder = yield* fs.makeTempDirectoryScoped();
  const template = yield* fs.makeTempDirectoryScoped();
  yield* fs.writeFileString(Path.join(template, "game.txt"), "starter");
  const starter = {
    template,
    prepare: (folder: string) =>
      fs.readFileString(Path.join(folder, "game.txt")).pipe(Effect.orDie),
  };
  const input = { name: "My Game", parentFolder };
  return { fs, starter, input, store: yield* ProjectStore };
});

it.effect("creates a committed game and never replaces an existing folder", () =>
  Effect.gen(function* () {
    const { starter, input, store, fs } = yield* fixture;
    yield* fs.writeFileString(Path.join(starter.template, ".env.local"), "local-only");
    const project = yield* create(starter, input);
    assert.isFalse(yield* fs.exists(Path.join(project.folder, ".env.local")));
    assert.deepStrictEqual(yield* store.list, [project]);
    assert.strictEqual(
      execFileSync("git", ["show", "HEAD:game.txt"], { cwd: project.folder, encoding: "utf8" }),
      "starter",
    );
    const file = Path.join(project.folder, "game.txt");
    yield* fs.writeFileString(file, "user edit");
    yield* Effect.flip(create(starter, input));
    assert.strictEqual(yield* fs.readFileString(file), "user edit");
    assert.deepStrictEqual(yield* fs.readDirectory(input.parentFolder), [input.name]);
  }).pipe(Effect.provide(services)),
);

it.effect("does not recreate a missing folder behind an existing project", () =>
  Effect.gen(function* () {
    const { starter, input, store, fs } = yield* fixture;
    const project = yield* create(starter, input);
    yield* fs.rename(project.folder, project.folder + "-moved");
    assert.match((yield* Effect.flip(create(starter, input))).reason, /already belongs/);
    assert.deepStrictEqual(yield* store.list, [project]);
    assert.isFalse(yield* fs.exists(project.folder));
  }).pipe(Effect.provide(services)),
);

it.effect("opens a committed game and only reconnects a matching moved folder", () =>
  Effect.gen(function* () {
    const { starter, input, store, fs } = yield* fixture;
    for (const file of ["package.json", "default.project.json", "rbx-forge.config.ts"])
      yield* fs.writeFileString(Path.join(starter.template, file), "{}");
    const original = yield* create(starter, input);
    const legacy = Path.join(original.folder, ".git", "rofoundry-id");
    yield* fs.remove(legacy);
    assert.isTrue(yield* available(original));
    assert.strictEqual(yield* fs.readFileString(legacy), original.id);
    const moved = original.folder + "-moved";
    yield* fs.rename(original.folder, moved);
    assert.isFalse(yield* available(original));
    const other = yield* create(starter, { ...input, name: "Other" });
    yield* Effect.flip(openFolder({ folder: other.folder, replace: original.id }));
    yield* Effect.flip(openFolder({ folder: moved }));
    const saved = yield* openFolder({ folder: moved, replace: original.id });
    assert.deepStrictEqual(saved, { ...original, folder: moved });
    assert.isTrue(yield* available(saved));
    assert.deepStrictEqual(yield* openFolder({ folder: moved }), saved);
    assert.strictEqual((yield* store.list).length, 2);
    const copy = Path.join(input.parentFolder, "Imported");
    yield* fs.copy(moved, copy);
    const marker = Path.join(copy, ".git", "rofoundry-id");
    yield* fs.writeFileString(marker, "../other");
    yield* Effect.flip(openFolder({ folder: copy }));
    yield* fs.remove(marker);
    const imported = yield* openFolder({ folder: copy });
    assert.notStrictEqual(imported.id, original.id);
    assert.strictEqual(yield* fs.readFileString(marker), imported.id);
    assert.deepStrictEqual(yield* openFolder({ folder: copy }), imported);
  }).pipe(Effect.provide(services)),
);

it.effect("identifies missing parent folders before preparing a game", () =>
  Effect.gen(function* () {
    const { starter, input } = yield* fixture;
    const failure = yield* Effect.flip(
      create(starter, { ...input, parentFolder: Path.join(input.parentFolder, "missing") }),
    );
    assert.strictEqual(failure.field, "folder");
    assert.strictEqual(
      (yield* Effect.flip(openFolder({ folder: input.parentFolder }))).field,
      "repository",
    );
  }).pipe(Effect.provide(services)),
);

it.effect("rejects unsafe names and leaves no project after a failed install", () =>
  Effect.gen(function* () {
    const { starter, input, store, fs } = yield* fixture;
    for (const name of ["", "..", "aux.txt", "a/b", "a\\b", "foo:bar"]) {
      yield* Effect.flip(create(starter, { ...input, name }));
    }
    const failure = new ProjectError({ reason: "Install failed" });
    assert.strictEqual(
      yield* Effect.flip(create({ ...starter, prepare: () => Effect.fail(failure) }, input)),
      failure,
    );
    assert.deepStrictEqual(yield* store.list, []);
    assert.deepStrictEqual(yield* fs.readDirectory(input.parentFolder), []);
  }).pipe(Effect.provide(services)),
);
