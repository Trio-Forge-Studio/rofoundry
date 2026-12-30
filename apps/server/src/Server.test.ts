import * as Path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, it } from "@effect/vitest";
import {
  type AnimationClip,
  vfxGuideExample,
  LicenseRequired,
  ProjectId,
  ProjectIcon,
  ProjectSettings,
  type RigModel,
  rpcUrl,
} from "@rofoundry/contracts";
import { storyUrl } from "@rofoundry/contracts/ipc";
import { hubProduct, sessionDigest, signLicense } from "@rofoundry/contracts/cloud";
import { connect } from "@rofoundry/contracts/client";
import { Diagnostics } from "@rofoundry/contracts/diagnostics";
import * as Schema from "effect/Schema";
import * as Deferred from "effect/Deferred";
import * as Option from "effect/Option";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import { vi } from "vitest";

import * as Server from "./Server.ts";
import { providers } from "./agents/Adapters.ts";
import * as Toolchain from "./toolchain/Toolchain.ts";
import * as Worktrees from "./worktrees/Worktrees.ts";
import * as TurnImages from "./threads/TurnImages.ts";
import { archive } from "./playtest/Evidence.ts";
import { encodePng } from "./studio/Screenshot.ts";

const startAt = (
  directory?: string,
  git = false,
  verify: Effect.Effect<void> = Effect.void,
  cloud: Pick<NonNullable<Parameters<typeof Server.layer>[4]>, "cloudOrigin" | "license"> = {},
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = directory ?? (yield* fs.makeTempDirectoryScoped());
    const template = yield* fs.makeTempDirectoryScoped();
    yield* fs.writeFileString(Path.join(template, "starter.txt"), "game");
    return yield* Server.listen.pipe(
      Effect.provide(
        yield* Layer.build(
          Server.layer(
            home,
            Path.resolve(import.meta.dirname, "../drizzle"),
            {
              template,
              prepare: () => Effect.void,
            },
            Path.resolve(import.meta.dirname, "speech/engineWorker.ts"),
            {
              ...cloud,
              threads: {
                create: (project, id, title) =>
                  git
                    ? Worktrees.create({
                        project,
                        title,
                        dataDirectory: home,
                        threadId: id,
                      })
                    : Effect.succeed({
                        folder: Path.join(project.folder, id),
                        branch: id,
                        baseCommit: "test",
                      }),
                verify: (project, thread) =>
                  git
                    ? Worktrees.verify({
                        project,
                        dataDirectory: home,
                        threadId: thread.id,
                        worktree: thread,
                      })
                    : verify,
                prepare: () => Effect.void,
                rename: (_, _thread, title, save) => save(title),
                discard: () => Effect.void,
                images: TurnImages.make(home),
                generateTitle: (provider, name, prompt, model, effort) =>
                  Effect.succeed([provider, model, effort, name, prompt].filter(Boolean).join(" ")),
                run: ({ emit, ask, sessionId, thread, model, effort, fast, onSession, prompt }) =>
                  Effect.promise(async () => {
                    if (prompt === "Interrupt this") {
                      onSession?.("accepted-session");
                      emit({ kind: "tool", text: "Started" });
                      return new Promise<never>(() => {});
                    }
                    emit({ kind: "tool", text: "Edit" });
                    emit({
                      kind: "assistant",
                      text:
                        thread.provider === "codex"
                          ? [thread.provider, model, effort, fast].join(" ")
                          : (sessionId ?? "First"),
                    });
                    if (await ask({ tool: "Edit", description: "config.ts" })) {
                      emit({ kind: "assistant", text: " turn" });
                      emit({
                        kind: "usage",
                        text: "Turn usage",
                        usage:
                          thread.provider === "claude"
                            ? { input: 11, cached: 5, written: 2, output: 4, usd: 0.01 }
                            : { input: 21, cached: 7, written: 0, output: 3 },
                      });
                    }
                    return "Resumed";
                  }),
              },
            },
          ),
        ),
      ),
    );
  });

const start = startAt();

it.live(
  "lists VFX from the verified worktree of the requested thread",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const client = yield* connect(yield* startAt(home, true));
      const project = yield* client.createProject({ name: "VFX", parentFolder: home });
      const first = yield* client.createThread({ projectId: project.id, title: "First" });
      const second = yield* client.createThread({ projectId: project.id, title: "Second" });
      const input = { threadId: first.id };
      assert.deepEqual(yield* client.listVfx(input), []);
      const folder = Path.join(first.folder, "vfx");
      yield* fs.makeDirectory(folder);
      const file = Path.join(folder, "impact.vfx.json");
      yield* fs.writeFileString(file, JSON.stringify(vfxGuideExample));
      assert.deepEqual(yield* client.listVfx(input), [
        { file: "impact.vfx.json", effect: vfxGuideExample },
      ]);
      assert.deepEqual(yield* client.listVfx({ threadId: second.id }), []);
      yield* fs.writeFileString(file, '{"version":');
      const entries = yield* client.listVfx(input);
      assert.equal(entries[0]?.file, "impact.vfx.json");
      assert.property(entries[0], "error");
      execFileSync("git", ["switch", "--detach"], {
        cwd: first.folder,
        windowsHide: true,
        stdio: "pipe",
      });
      assert.include(
        (yield* Effect.flip(client.listVfx(input))).message,
        "registration or branch changed",
      );
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  30_000,
);

it.live(
  "lists animations from the verified worktree and reports invalid edits",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const client = yield* connect(yield* startAt(home, true));
      const project = yield* client.createProject({ name: "Animations", parentFolder: home });
      const first = yield* client.createThread({ projectId: project.id, title: "First" });
      const second = yield* client.createThread({ projectId: project.id, title: "Second" });
      const input = { threadId: first.id };
      assert.deepEqual(yield* client.listAnimations(input), []);
      const folder = Path.join(first.folder, "animations");
      yield* fs.makeDirectory(folder);
      const file = "nod.animation.json";
      const clip: AnimationClip = {
        version: 1,
        name: "Nod",
        rig: "R6",
        duration: 1,
        loop: false,
        tracks: [{ joint: "Head", keys: [{ time: 0.5, rotation: [20, 0, 0] }] }],
      };
      yield* fs.writeFileString(Path.join(folder, file), JSON.stringify(clip));
      const [listed] = yield* client.listAnimations(input);
      assert.deepInclude(listed, { file, clip });
      assert.deepEqual(yield* client.listAnimations({ threadId: second.id }), []);
      yield* fs.writeFileString(Path.join(folder, file), '{"version":');
      const [invalid] = yield* client.listAnimations(input);
      assert.equal(invalid?.file, file);
      assert.property(invalid, "error");
      execFileSync("git", ["switch", "--detach"], {
        cwd: first.folder,
        windowsHide: true,
        stdio: "pipe",
      });
      assert.include(
        (yield* Effect.flip(client.listAnimations(input))).message,
        "registration or branch changed",
      );
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  30_000,
);

it.live(
  "registers rig authoring and lists revisions from the verified worktree",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const template = yield* fs.makeTempDirectoryScoped();
      yield* fs.writeFileString(Path.join(template, "starter.txt"), "game");
      using spies = new DisposableStack();
      // The starter of this test is no game, so it has no tools to install.
      spies
        .use(vi.spyOn(Toolchain, "prepare"))
        .mockImplementation(() => Effect.succeed({ bun: "", rojo: "", env: {} }));
      const discovered = yield* Deferred.make<unknown>();
      spies.use(vi.spyOn(providers.codex, "run")).mockImplementation(({ mcp }) =>
        Effect.promise(async () => {
          const response = await fetch(mcp.url, {
            method: "POST",
            headers: { authorization: `Bearer ${mcp.token}`, "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
          });
          return response.json();
        }).pipe(
          Effect.flatMap((result) => Deferred.succeed(discovered, result)),
          Effect.asVoid,
        ),
      );
      const connection = yield* Server.listen.pipe(
        Effect.provide(
          yield* Layer.build(
            Server.layer(
              home,
              Path.resolve(import.meta.dirname, "../drizzle"),
              { template, prepare: () => Effect.void },
              Path.resolve(import.meta.dirname, "speech/engineWorker.ts"),
            ),
          ),
        ),
      );
      const client = yield* connect(connection);
      const project = yield* client.createProject({ name: "Custom rigs", parentFolder: home });
      const first = yield* client.createThread({
        projectId: project.id,
        title: "First",
        provider: "codex",
      });
      const second = yield* client.createThread({ projectId: project.id, title: "Second" });
      yield* client.sendMessage({ threadId: first.id, prompt: "List tools" });
      const {
        result: { tools },
      } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          result: Schema.Struct({ tools: Schema.Array(Schema.Struct({ name: Schema.String })) }),
        }),
      )(yield* Deferred.await(discovered).pipe(Effect.timeout("5 seconds")));
      assert.include(
        tools.map(({ name }) => name),
        "rig_validate",
      );
      const input = { threadId: first.id };
      assert.deepEqual(yield* client.listRigs(input), []);
      const folder = Path.join(first.folder, "rigs");
      yield* fs.makeDirectory(folder);
      const file = "beacon.rig.json";
      const path = Path.join(folder, file);
      const model: RigModel = {
        version: 1,
        name: "Beacon",
        rootHeight: 0,
        joints: [
          {
            name: "Base",
            parent: "HumanoidRootPart",
            offset: [0, 0, 0],
            parts: [{ shape: "Block", size: [1, 1, 1], position: [0, 0, 0], color: "#ffffff" }],
          },
        ],
        clips: [],
      };
      yield* fs.writeFileString(path, JSON.stringify(model));
      assert.deepEqual(yield* client.listRigs(input), [{ file, model }]);
      assert.deepEqual(yield* client.listRigs({ threadId: second.id }), []);
      yield* fs.writeFileString(path, JSON.stringify({ ...model, rootHeight: -1 }));
      const [invalid] = yield* client.listRigs(input);
      assert.equal(invalid?.file, file);
      assert.property(invalid, "error");
      yield* fs.writeFileString(path, JSON.stringify(model));
      assert.deepEqual(yield* client.listRigs(input), [{ file, model }]);
      yield* fs.remove(path);
      assert.deepEqual(yield* client.listRigs(input), []);
      execFileSync("git", ["switch", "--detach"], {
        cwd: first.folder,
        windowsHide: true,
        stdio: "pipe",
      });
      assert.include(
        (yield* Effect.flip(client.listRigs(input))).message,
        "registration or branch changed",
      );
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  30_000,
);

it.live("keeps the diagnostics opt-out across server restarts", () =>
  Effect.gen(function* () {
    const home = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
    yield* Effect.scoped(
      Effect.gen(function* () {
        const client = yield* connect(yield* startAt(home));
        assert.isTrue(yield* client.telemetrySetting());
        yield* client.setTelemetry({ enabled: false });
        assert.isFalse(yield* client.telemetrySetting());
      }),
    );
    const client = yield* connect(yield* startAt(home));
    assert.isFalse(yield* client.telemetrySetting());
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live(
  "reviews the exact thread's commit and playtest over RPC before merging",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const client = yield* connect(yield* startAt(home, true));
      const project = yield* client.createProject({ name: "Game", parentFolder: home });
      const projectId = project.id;
      const thread = yield* client.createThread({ projectId, title: "Feature" });
      const threadId = thread.id;
      const git = (cwd: string, ...args: string[]) =>
        execFileSync("git", args, {
          cwd,
          windowsHide: true,
          encoding: "utf8",
          stdio: "pipe",
        }).trim();
      const commit = (folder: string) => {
        git(
          folder,
          "-c",
          "user.name=Test",
          "-c",
          "user.email=test@localhost",
          "commit",
          "--no-gpg-sign",
          "--allow-empty",
          "-am",
          // Two empty commits on one parent within a second would otherwise share a hash.
          `Edit ${randomUUID()}`,
        );
        return git(folder, "rev-parse", "HEAD");
      };
      const edit = Path.join(thread.folder, "starter.txt");
      yield* fs.writeFileString(edit, "new game");
      const revision = commit(thread.folder);
      git(thread.folder, "branch", "--set-upstream-to=main");
      git(thread.folder, "tag", thread.branch, thread.baseCommit);
      const round = randomUUID();
      const capture = yield* Effect.promise(() =>
        encodePng({ width: 1, height: 1, rgba: "AAAAAA==" }),
      );
      assert.isOk(capture);
      const { data } = capture;
      yield* archive(home, { threadId, projectId, folder: thread.folder }, revision, {
        structuredContent: { round, scenario: "boot", verdict: "PASS", reasons: [] },
        images: [{ name: "hud", mimeType: "image/png", data }],
      });
      const review = yield* client.branchReview({ threadId });
      assert.equal(review.baseBranch, "main");
      assert.equal(review.baseCommit, thread.baseCommit);
      assert.equal(review.branch, thread.branch);
      assert.equal(review.commit, revision);
      assert.isTrue(review.canMerge);
      assert.include(review.diff, "+new game");
      assert.equal(review.evidence[0]?.verdict, "PASS");
      assert.equal(
        yield* client.reviewCapture({ threadId, commit: revision, round, name: "hud" }),
        data,
      );
      yield* Effect.flip(
        client.reviewCapture({ threadId, commit: thread.baseCommit, round, name: "hud" }),
      );
      const stage = yield* client.requestReview({ threadId });
      assert.deepEqual(stage.evidence, review.evidence);
      yield* client.declineReview({ threadId, requestId: stage.requestId });
      yield* Effect.flip(client.requestReview({ threadId, target: "live" }));
      yield* archive(home, { threadId, projectId, folder: thread.folder }, revision, {
        structuredContent: { round: randomUUID(), scenario: "boot", verdict: "FAIL", reasons: [] },
      });
      assert.include((yield* Effect.flip(client.mergeBranch(review))).message, "results changed");
      const failed = yield* client.branchReview({ threadId });
      assert.equal(failed.evidence[0]?.verdict, "FAIL");
      const next = commit(thread.folder);
      yield* Effect.flip(client.mergeBranch({ ...failed, commit: next }));
      yield* Effect.flip(client.mergeBranch(failed));
      assert.equal(git(project.folder, "rev-parse", "HEAD"), thread.baseCommit);
      const current = yield* client.branchReview({ threadId });
      assert.isEmpty(current.evidence);
      yield* client.mergeBranch(current);
      assert.equal(git(project.folder, "rev-parse", "HEAD"), next);
      assert.equal(yield* fs.readFileString(Path.join(project.folder, "starter.txt")), "new game");
      yield* Effect.flip(client.mergeBranch(current));
      assert.isFalse((yield* client.branchReview({ threadId })).canMerge);
      commit(thread.folder);
      const update = yield* client.branchReview({ threadId });
      const local = Path.join(project.folder, "local.txt");
      yield* fs.writeFileString(local, "keep");
      yield* Effect.flip(client.mergeBranch(update));
      assert.equal(yield* fs.readFileString(local), "keep");
      yield* fs.remove(local);
      const clean = yield* client.branchReview({ threadId });
      git(project.folder, "switch", "-c", "(detached)");
      yield* Effect.flip(client.mergeBranch(clean));
      assert.equal(git(project.folder, "rev-parse", "HEAD"), next);
      commit(project.folder);
      const diverged = yield* client.branchReview({ threadId });
      assert.equal(diverged.baseBranch, "(detached)");
      assert.include(diverged.reason, "diverged");
      git(project.folder, "switch", "-c", "main\u2028feature");
      const renamed = yield* client.branchReview({ threadId });
      assert.equal(renamed.baseBranch, "main\u2028feature");
      assert.include(renamed.reason, "diverged");
      git(project.folder, "switch", "--detach");
      const detached = yield* Effect.flip(client.branchReview({ threadId }));
      assert.include(detached.message, "Check out a branch");
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  60_000,
);

it.live(
  "deleting a project leaves no file and no record of it, and does not touch the others",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const games = yield* fs.makeTempDirectoryScoped();
      const client = yield* connect(yield* startAt(home, true));
      const { databasePath } = yield* client.serverInfo();
      const database = new DatabaseSync(databasePath);
      yield* Effect.addFinalizer(() => Effect.sync(() => database.close()));
      const write = (path: string, content: string) =>
        Effect.andThen(
          fs.makeDirectory(Path.dirname(path), { recursive: true }),
          fs.writeFileString(path, content),
        );
      /** A project with something in every place the hub stores data. */
      const fill = Effect.fnUntraced(function* (name: string) {
        const project = yield* client.createProject({ name, parentFolder: games });
        const projectId = project.id;
        const parent = yield* client.createThread({ projectId, title: "Parent" });
        yield* client.sendMessage({ threadId: parent.id, prompt: "Interrupt this" });
        const child = yield* client.createThread({ projectId, title: "Child" });
        const release = randomUUID();
        database
          .prepare("update threads set parentThreadId = ? where id = ?")
          .run(parent.id, child.id);
        database
          .prepare(
            "insert into turns (id, threadId, prompt, senderThreadId, createdAt) values (?, ?, 'Go', ?, '0')",
          )
          .run(randomUUID(), child.id, parent.id);
        database
          .prepare(
            "insert into queued_messages (id, threadId, prompt, options, createdAt) values (?, ?, 'Next', '{}', '0')",
          )
          .run(randomUUID(), parent.id);
        database
          .prepare(
            'insert into publications (id, projectId, threadId, "commit", universeId, placeId, acceptedBy, acceptedAt, version) values (?, ?, ?, ?, ?, ?, ?, ?, 1)',
          )
          .run(release, projectId, parent.id, "c", "1", "2", "user", "0");
        database
          .prepare("insert into presets (projectId, name, settings) values (?, 'Fast', '{}')")
          .run(projectId);
        database
          .prepare("insert into project_artwork (projectId, kind) values (?, 'icon')")
          .run(projectId);
        const { data } = yield* Effect.promise(async () => {
          const image = await encodePng({ width: 1, height: 1, rgba: "AAAAAA==" });
          assert.isOk(image);
          return image;
        });
        const commit = parent.baseCommit;
        for (const threadId of [parent.id, child.id]) {
          yield* write(Path.join(home, "attachments", threadId, "image.png"), data);
          yield* write(Path.join(home, "map-reviews", threadId + ".json"), "{}");
          const folder = threadId === parent.id ? parent.folder : child.folder;
          yield* archive(home, { threadId, projectId, folder }, commit, {
            structuredContent: {
              round: randomUUID(),
              scenario: "boot",
              verdict: "PASS",
              reasons: [],
            },
            images: [{ name: "hud", mimeType: "image/png", data }],
          });
        }
        yield* write(Path.join(home, "releases", release + ".rbxl"), "place");
        yield* write(Path.join(home, "projects", projectId, "memory.md"), "Remember this.");
        return {
          project,
          ids: [projectId, parent.id, child.id, release],
          threads: [parent, child],
        };
      });
      /** Every row, and every file by its path and content, that names one of the IDs. */
      const mentions = Effect.fnUntraced(function* (ids: readonly string[]) {
        const found: string[] = [];
        const tables = database
          .prepare("select name from sqlite_master where type = 'table'")
          .all()
          .map(({ name }) => String(name));
        for (const table of tables)
          for (const row of database.prepare(`select * from "${table}"`).all())
            if (ids.some((id) => JSON.stringify(row).includes(id))) found.push(table);
        for (const root of [home, games])
          for (const file of yield* fs.readDirectory(root, { recursive: true })) {
            const path = Path.join(root, file);
            if (path.startsWith(databasePath)) continue;
            const { type } = yield* fs.stat(path);
            const content = type === "File" ? yield* fs.readFileString(path) : "";
            if (ids.some((id) => file.includes(id) || content.includes(id))) found.push(file);
          }
        return found.toSorted();
      });

      const deleted = yield* fill("Doomed");
      const kept = yield* fill("Kept");
      const before = yield* mentions(kept.ids);
      for (const expected of [
        "projects",
        "threads",
        "turns",
        "queued_messages",
        "publications",
        "presets",
        "project_artwork",
      ])
        assert.include(yield* mentions(deleted.ids), expected);
      const [active] = deleted.threads;
      assert.isOk(active);

      assert.sameMembers(
        [...(yield* client.deleteProject({ projectId: deleted.project.id }))],
        deleted.threads.map(({ id }) => id),
      );

      assert.deepEqual(yield* mentions(deleted.ids), []);
      assert.deepEqual(yield* fs.readDirectory(games), ["Kept"]);
      assert.sameMembers(
        yield* fs.readDirectory(Path.join(home, "worktrees")),
        kept.threads.map(({ id }) => id),
      );
      assert.lengthOf(database.prepare("pragma foreign_key_check").all(), 0);
      assert.deepEqual(yield* mentions(kept.ids), before);
      assert.deepEqual(
        (yield* client.listProjects()).map(({ id }) => id),
        [kept.project.id],
      );
      for (const refused of [
        client.deleteProject({ projectId: deleted.project.id }),
        client.createThread({ projectId: deleted.project.id, title: "Late" }),
        client.sendMessage({ threadId: active.id, prompt: "Late" }),
      ])
        assert.include((yield* Effect.flip(refused)).message, "no longer exists");
      assert.isFalse(
        (yield* client.branchReview({ threadId: kept.threads[0]!.id })).commit === undefined,
      );
      // The name and the folder are free again.
      yield* client.createProject({ name: "Doomed", parentFolder: games });
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  60_000,
);

it.live(
  "a clean server restart waits for model sync and resumes Claude with a fresh approval",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const enabled = { enabled: true, hidden: [], custom: [] };
      const settings = { providers: { claude: enabled, codex: enabled } };
      const threadId = yield* Effect.gen(function* () {
        const client = yield* connect(yield* startAt(home));
        yield* client.setAgentModels(settings);
        const project = yield* client.createProject({ name: "Restart", parentFolder: home });
        const { id } = yield* client.startThread({
          projectId: project.id,
          provider: "claude",
          model: "fixture",
          prompt: "Interrupt this",
        });
        yield* client.watchThread({ threadId: id }).pipe(
          Stream.filter((s) => s.messages.some((m) => m.text === "Started")),
          Stream.runHead,
        );
        return id;
      }).pipe(Effect.scoped);
      const verified = yield* Deferred.make<void>();
      const client = yield* connect(yield* startAt(home, false, Deferred.await(verified)));
      const read = client.watchThread({ threadId }).pipe(
        Stream.take(1),
        Stream.runCollect,
        Effect.map((rows) => rows[0]!),
      );
      assert.isFalse((yield* read).running);
      yield* client.setAgentModels(settings);
      yield* client.setAgentModels(settings);
      yield* Deferred.succeed(verified, undefined);
      const [pending] = yield* client.watchThread({ threadId }).pipe(
        Stream.filter((s) => !!s.permission),
        Stream.take(1),
        Stream.runCollect,
      );
      assert.isDefined(pending);
      assert.deepStrictEqual(
        pending.messages.map((m) => m.text),
        [
          "Interrupt this",
          "Started",
          "Turn stopped.",
          "Continuing the interrupted turn.",
          "Edit",
          "accepted-session",
        ],
      );
      yield* client.respond({ threadId, requestId: pending.permission!.id, allow: true });
      const done = yield* read.pipe(Effect.repeat({ until: (s) => !s.running }));
      assert.isTrue(done.messages.some((m) => m.text === "accepted-session turn"));
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("records startup and correlates WebSocket RPC calls with service spans", () =>
  Effect.gen(function* () {
    const server = yield* Layer.build(Layer.fresh(Diagnostics.layer));
    const connection = yield* start.pipe(Effect.provide(server));
    const client = yield* connect(connection);
    yield* client.listProjects();
    const { snapshot } = yield* Diagnostics;
    const renderer = yield* snapshot;
    const { spans, logs } = yield* Diagnostics.use((service) => service.snapshot).pipe(
      Effect.provide(server),
    );
    assert.notInclude(JSON.stringify({ spans, logs, renderer }), connection.token);
    assert.isTrue(spans.some((span) => span.name === "migrate"));
    const rpc = renderer.spans.find(
      (span) => span.name === "listProjects" && span.kind === "client",
    );
    const handler = spans.find((span) => span.name === "listProjects" && span.kind === "server");
    assert.isDefined(rpc);
    assert.isDefined(handler);
    assert.strictEqual(handler.parentSpanId, rpc.spanId);
    assert.strictEqual(handler.traceId, rpc.traceId);
    assert.isTrue(
      spans.some(
        (span) => span.name === "ProjectStore.list" && span.parentSpanId === handler.spanId,
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeFileSystem.layer, Diagnostics.layer))),
);

it.live("only the launcher credential can read the migrated database over WebSocket", () =>
  Effect.gen(function* () {
    const connection = yield* start;
    for (const token of [undefined, "invalid", "0".repeat(64)]) {
      const rejected = yield* Effect.callback<boolean>((resume) => {
        const socket = new WebSocket(rpcUrl(connection), token);
        socket.addEventListener("open", () => resume(Effect.succeed(false)));
        socket.addEventListener("error", () => resume(Effect.succeed(true)));
        return Effect.sync(() => socket.close());
      });
      assert.isTrue(rejected);
    }
    const client = yield* connect(connection);
    assert.deepStrictEqual(yield* client.listProjects(), []);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("refuses product calls until the account holds a license", () =>
  Effect.gen(function* () {
    const pair = yield* Effect.promise(() =>
      crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]),
    );
    const base64 = (format: "pkcs8" | "raw", key: CryptoKey) =>
      Effect.promise(async () =>
        Buffer.from(await crypto.subtle.exportKey(format, key)).toString("base64"),
      );
    const signingKey = yield* base64("pkcs8", pair.privateKey);
    const purchaseUrl = "https://example.test/account";
    let owned = false;
    const request: typeof fetch = async () => {
      if (!owned) return Response.json({ purchaseUrl }, { status: 403 });
      const iat = Math.floor(Date.now() / 1000);
      const sid = await sessionDigest("session");
      const claims = { sub: "u1", sid, products: [hubProduct], iat, exp: iat + 3600 };
      return Response.json({ token: await signLicense(claims, signingKey) });
    };
    const store = (token: string | null) => ({
      read: Effect.sync(() => token),
      write: (next: string) => Effect.sync(() => void (token = next)),
      remove: Effect.sync(() => void (token = null)),
    });
    const connection = yield* startAt(undefined, false, Effect.void, {
      cloudOrigin: "https://api.example.test",
      license: {
        publicKey: yield* base64("raw", pair.publicKey),
        session: store("session"),
        saved: store(null),
        request,
      },
    });
    const client = yield* connect(connection);
    assert.instanceOf(yield* Effect.flip(client.listProjects()), LicenseRequired);
    assert.instanceOf(
      yield* Effect.flip(Stream.runHead(client.watchThreadActivity())),
      LicenseRequired,
    );
    const unlicensed = { state: "unlicensed", purchaseUrl } as const;
    assert.deepStrictEqual(yield* Stream.runHead(client.watchLicense()), Option.some(unlicensed));
    owned = true;
    assert.deepStrictEqual(yield* client.checkLicense(), { state: "licensed" });
    assert.deepStrictEqual(yield* client.listProjects(), []);
    assert.isTrue(Option.isSome(yield* Stream.runHead(client.watchThreadActivity())));
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("only the launcher credential can ask for a story bundle", () =>
  Effect.gen(function* () {
    const connection = yield* start;
    const read = (authorization?: string) =>
      Effect.promise(() =>
        fetch(storyUrl(connection, "rofoundry-story-closed", "bundle.json"), {
          headers: authorization ? { authorization } : {},
        }),
      ).pipe(Effect.map((response) => response.status));
    assert.strictEqual(yield* read(), 401);
    assert.strictEqual(yield* read("Bearer " + "0".repeat(64)), 401);
    assert.strictEqual(yield* read("Bearer " + connection.token), 404);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("one client can disconnect while another continues to query the same store", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const connection = yield* start;
    const client = yield* connect(connection);
    const info = yield* client.serverInfo();
    const project = yield* Effect.gen(function* () {
      const other = yield* connect(connection);
      assert.deepStrictEqual(yield* other.serverInfo(), info);
      const steps: string[] = [];
      const created = yield* other.createProject(
        { name: "Test game", parentFolder: info.dataDirectory },
        (step) => steps.push(step),
      );
      assert.deepStrictEqual(steps, ["copying", "installing", "committing"]);
      return created;
    }).pipe(Effect.scoped);
    assert.isTrue(yield* fs.exists(info.databasePath));
    assert.deepStrictEqual(yield* client.listProjects(), [project]);
    const duplicate = yield* Effect.flip(
      client.createProject({ name: project.name, parentFolder: info.dataDirectory }),
    );
    assert.match(duplicate.message, /already exists/);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("searches only the current project's user and assistant messages", () =>
  Effect.gen(function* () {
    const client = yield* connect(yield* start);
    const { dataDirectory, databasePath } = yield* client.serverInfo();
    const project = yield* client.createProject({ name: "Search", parentFolder: dataDirectory });
    const { id } = yield* client.createThread({ projectId: project.id, title: "Colors" });
    {
      using db = new DatabaseSync(databasePath);
      db.prepare(
        "INSERT INTO turns (id, threadId, prompt, createdAt, result) VALUES (?, ?, ?, '1', ?)",
      ).run(
        randomUUID(),
        id,
        "After an update",
        JSON.stringify([
          { kind: "assistant", text: "A bright blue sky" },
          { kind: "tool", text: "Hidden tool log" },
        ]),
      );
    }
    const search = (query: string) => client.searchThreads({ projectId: project.id, query });
    assert.deepStrictEqual(yield* search("UPDATE"), [{ id, snippet: "After an update" }]);
    assert.deepStrictEqual(yield* search("blue"), [{ id, snippet: "A bright blue sky" }]);
    assert.deepStrictEqual(yield* search("hidden"), []);
    const second = yield* client.createProject({ name: "Other", parentFolder: dataDirectory });
    assert.deepStrictEqual(
      yield* client.searchThreads({ projectId: second.id, query: "blue" }),
      [],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("keeps earlier usage and the history cursor through a turn and resubscription", () =>
  Effect.gen(function* () {
    const client = yield* connect(yield* start);
    const { dataDirectory, databasePath } = yield* client.serverInfo();
    const project = yield* client.createProject({ name: "History", parentFolder: dataDirectory });
    const { id: threadId } = yield* client.createThread({ projectId: project.id, title: "Long" });
    const usage = { input: 10, cached: 2, written: 3, output: 4, usd: 0.5 };
    const ids = Array.from({ length: 21 }, () => randomUUID());
    {
      using db = new DatabaseSync(databasePath);
      const insert = db.prepare(
        "INSERT INTO turns (id, threadId, prompt, createdAt, result) VALUES (?, ?, ?, '1', ?)",
      );
      const result = JSON.stringify([{ id: "old", kind: "usage", text: "Turn usage", usage }]);
      for (const [i, id] of ids.entries()) insert.run(id, threadId, String(i), i ? "[]" : result);
    }

    const watch = client.watchThread({ threadId });
    const updates = yield* Stream.toQueue(watch, { capacity: 1 });
    const initial = yield* Queue.take(updates);
    assert.strictEqual(initial.before, ids[1]);
    assert.deepStrictEqual(initial.earlierUsage, {
      ...usage,
      ms: 0,
      timedOutput: 0,
      tokenTurns: 1,
      costTurns: 1,
    });
    yield* client.sendMessage({ threadId, prompt: "Next" });
    const pending = yield* Queue.take(updates).pipe(
      Effect.repeat({ until: (state) => !!state.permission }),
    );
    assert.strictEqual(pending.before, initial.before);
    assert.deepStrictEqual(pending.earlierUsage, initial.earlierUsage);
    assert.strictEqual(pending.messages.at(-3)?.text, "Next");
    const [reopened] = yield* watch.pipe(Stream.take(1), Stream.runCollect);
    assert.deepStrictEqual(reopened, pending);
    yield* client.respond({ threadId, requestId: pending.permission!.id, allow: true });
    const done = yield* Queue.take(updates).pipe(
      Effect.repeat({ until: (state) => !state.running }),
    );
    assert.strictEqual(done.before, initial.before);
    assert.deepStrictEqual(done.earlierUsage, initial.earlierUsage);
    assert.strictEqual(done.messages.at(-2)?.text, "First turn");
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("routes permissions and interruptions only to the requesting turn", () =>
  Effect.gen(function* () {
    const connection = yield* start;
    const client = yield* connect(connection);
    const info = yield* client.serverInfo();
    const project = yield* client.createProject({
      name: "Conversation",
      parentFolder: info.dataDirectory,
    });
    const threads = yield* Stream.toQueue(client.watchThreads({ projectId: project.id }), {
      capacity: 1,
    });
    assert.deepStrictEqual(yield* Queue.take(threads), []);
    const { id: threadId } = yield* client.startThread({
      projectId: project.id,
      prompt: "Change config",
      provider: "claude",
    });
    const renamed = yield* Queue.take(threads).pipe(
      Effect.repeat({ until: (items) => items[0]?.title === "claude Conversation Change config" }),
    );
    assert.strictEqual(renamed[0]?.id, threadId);
    const other = yield* client.startThread({
      projectId: project.id,
      provider: "codex",
      prompt: "Update Codex",
      textModel: { provider: "claude", model: "title-model", effort: "low" },
      model: "local-test",
      effort: "high",
      fast: true,
    });
    const both = yield* Queue.take(threads).pipe(
      Effect.repeat({
        until: (items) => items[1]?.title === "claude title-model low Conversation Update Codex",
      }),
    );
    assert.strictEqual(both[1]?.branch, "claude title-model low Conversation Update Codex");
    assert.deepStrictEqual(both[1]?.initialOptions, {
      model: "local-test",
      effort: "high",
      fast: true,
    });
    assert.deepStrictEqual(
      both.map((item) => item.id),
      [threadId, other.id],
    );
    assert.deepEqual(
      both.map((t) => t.provider),
      ["claude", "codex"],
    );
    const wait = (running: boolean) =>
      client.watchThread({ threadId: other.id }).pipe(
        Stream.filter((state) => (running ? !!state.permission : !state.running)),
        Stream.take(1),
        Stream.runCollect,
        Effect.map((rows) => rows[0]!),
      );
    const updates = yield* Stream.toQueue(client.watchThread({ threadId }), { capacity: 1 });
    const pending = Queue.take(updates).pipe(
      Effect.repeat({ until: (state) => !!state.permission }),
    );
    const idle = Queue.take(updates).pipe(Effect.repeat({ until: (state) => !state.running }));
    for (const [index, text] of ["First turn", "Resumed turn"].entries()) {
      if (index > 0) yield* client.sendMessage({ threadId, prompt: "Update config" });
      const { permission, messages } = yield* pending;
      assert.deepStrictEqual(
        messages.filter((message) => message.kind === "user").map((message) => message.text),
        ["Change config", "Update config"].slice(0, index + 1),
      );
      const requestId = permission!.id;
      yield* Effect.flip(client.sendMessage({ threadId, prompt: "race" }));
      yield* Effect.flip(client.respond({ threadId: other.id, requestId, allow: true }));
      yield* client.respond({ threadId, requestId, allow: true });
      yield* Effect.flip(client.respond({ threadId, requestId, allow: true }));
      const done = yield* idle;
      assert.strictEqual(done.messages.at(-2)?.text, text);
      assert.strictEqual(done.messages.at(-2)?.id, messages.at(-1)?.id);
      assert.strictEqual(done.messages.at(-3), messages.at(-2));
      assert.isNull(done.permission);
    }
    yield* client.sendMessage({ threadId, prompt: "Deny this" });
    const waiting = yield* pending;
    yield* client.respond({ threadId, requestId: waiting.permission!.id, allow: false });
    assert.strictEqual((yield* idle).messages, waiting.messages);
    yield* client.sendMessage({ threadId, prompt: "Stop this" });
    yield* pending;
    const second = yield* wait(true);
    yield* client.interrupt({ threadId });
    const stopped = yield* idle;
    assert.strictEqual(stopped.messages.at(-1)?.text, "Turn stopped.");
    const reconnected = yield* connect(connection);
    const [restored] = yield* reconnected
      .watchThread({ threadId })
      .pipe(Stream.take(1), Stream.runCollect);
    assert.deepStrictEqual(restored, stopped);
    yield* client.respond({ threadId: other.id, requestId: second.permission!.id, allow: true });
    assert.strictEqual(
      (yield* wait(false)).messages.at(-2)?.text,
      "codex local-test high true turn",
    );
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live(
  "concurrent Claude and Codex approvals and usage stay separate across a server restart",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const threads = yield* Effect.gen(function* () {
        const client = yield* connect(yield* startAt(home));
        const project = yield* client.createProject({ name: "Bramble Bay", parentFolder: home });
        const pair = yield* Effect.all(
          (["claude", "codex"] as const).map((provider) =>
            client.createThread({ projectId: project.id, title: provider, provider }),
          ),
        );
        const pending = yield* Effect.forEach(
          pair,
          ({ id: threadId, provider }) =>
            Effect.gen(function* () {
              yield* client.sendMessage({ threadId, prompt: "Edit " + provider });
              const [request] = yield* client.watchThread({ threadId }).pipe(
                Stream.filter((state) => state.permission !== null),
                Stream.take(1),
                Stream.runCollect,
              );
              return { threadId, requestId: request!.permission!.id, allow: true };
            }),
          { concurrency: "unbounded" },
        );
        const [activity] = yield* client
          .watchThreadActivity()
          .pipe(Stream.take(1), Stream.runCollect);
        assert.deepEqual(
          activity!.threads,
          Object.fromEntries(pair.map((thread) => [thread.id, "waiting"])),
        );
        for (const request of pending) {
          const other = pending.find((p) => p.threadId !== request.threadId)!;
          const denied = yield* Effect.flip(
            client.respond({ ...request, threadId: other.threadId }),
          );
          assert.match(denied.message, /expired/);
        }
        yield* Effect.forEach(pending, (request) => client.respond(request), {
          concurrency: "unbounded",
        });
        for (const { threadId } of pending)
          yield* client.watchThread({ threadId }).pipe(
            Stream.filter((state) => !state.running),
            Stream.take(1),
            Stream.runDrain,
          );
        const [done] = yield* client.watchThreadActivity().pipe(Stream.take(1), Stream.runCollect);
        assert.deepEqual(done, {
          threads: Object.fromEntries(pair.map((thread) => [thread.id, "done"])),
          projects: { [project.id]: { working: 0, done: 2, waiting: 0, failed: 0 } },
        });
        const { snapshot } = yield* Diagnostics;
        const { spans } = yield* snapshot;
        for (const thread of pair) {
          const turn = spans.find(
            (span) => span.threadId === thread.id && span.name === `Agent.turn.${thread.provider}`,
          );
          assert.strictEqual(turn?.outcome, "success");
        }
        return pair;
      }).pipe(Effect.scoped);
      const reopened = yield* connect(yield* startAt(home));
      const [fresh] = yield* reopened.watchThreadActivity().pipe(Stream.take(1), Stream.runCollect);
      assert.deepEqual(fresh, { threads: {}, projects: {} });
      for (const thread of threads) {
        const [state] = yield* reopened
          .watchThread({ threadId: thread.id })
          .pipe(Stream.take(1), Stream.runCollect);
        assert.equal(state!.messages[0]?.text, "Edit " + thread.provider);
        assert.deepEqual(
          state!.messages.filter((m) => m.kind === "usage").map((m) => m.usage),
          thread.provider === "claude"
            ? [{ input: 11, cached: 5, written: 2, output: 4, usd: 0.01 }]
            : [{ input: 21, cached: 7, written: 0, output: 3 }],
        );
        assert.isNull(state!.permission);
        assert.isFalse(state!.running);
      }
    }).pipe(Effect.scoped, Effect.provide([NodeFileSystem.layer, Diagnostics.layer])),
);

it.live("persists a thread and isolates project memory through restart", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped();
    const { thread, other, fact } = yield* Effect.gen(function* () {
      const client = yield* connect(yield* startAt(home));
      const { id: projectId } = yield* client.createProject({ name: "First", parentFolder: home });
      const second = yield* client.createProject({ name: "Second", parentFolder: home });
      const created = yield* client.createThread({
        projectId,
        provider: "codex",
        title: "Review",
      });
      const saved = yield* client.saveFact({
        projectId,
        fact: { title: "HUD", kind: "convention", body: "Keep the score visible." },
      });
      yield* Effect.flip(
        client.deleteFact({
          projectId: second.id,
          previous: { id: saved.id, revision: saved.revision },
        }),
      );
      return { thread: created, other: second.id, fact: saved };
    }).pipe(Effect.scoped);
    const reopened = yield* connect(yield* startAt(home));
    const projectId = thread.projectId;
    assert.deepEqual((yield* reopened.listThreads({ projectId }))[0], thread);
    const facts = (id: typeof projectId) =>
      reopened.watchMemory({ projectId: id }).pipe(Stream.take(1), Stream.runCollect);
    assert.deepEqual(yield* facts(other), [[]]);
    assert.deepEqual(yield* facts(projectId), [[fact]]);
    const previous = { id: fact.id, revision: fact.revision };
    const next = yield* reopened.saveFact({
      projectId,
      previous,
      fact: { title: fact.title, kind: fact.kind, body: "Keep the score on the left." },
    });
    yield* Effect.flip(reopened.deleteFact({ projectId, previous }));
    yield* reopened.deleteFact({ projectId, previous: { id: next.id, revision: next.revision } });
    assert.deepEqual(yield* facts(projectId), [[]]);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.live("keeps the game folder and snapshots settings only for new threads", () =>
  Effect.gen(function* () {
    const client = yield* connect(yield* start);
    const { dataDirectory } = yield* client.serverInfo();
    const project = yield* client.createProject({ name: "Original", parentFolder: dataDirectory });
    const projectId = project.id;
    assert.deepStrictEqual(project.icon, { kind: "automatic" });
    const first = yield* client.createThread({ projectId, title: "First" });
    assert.strictEqual(first.defaultModel, null);
    const settings = {
      name: "Renamed",
      icon: { kind: "lucide", name: "FerrisWheel", color: "#8b5cf6" },
      defaultModel: { provider: "claude", model: "sonnet", effort: "high" },
    } as const;
    yield* client.updateProject({ projectId, settings: { name: settings.name } });
    yield* client.updateProject({ projectId, settings: { icon: settings.icon } });
    yield* client.updateProject({ projectId, settings: { defaultModel: settings.defaultModel } });
    assert.deepStrictEqual(yield* client.listProjects(), [
      {
        ...project,
        ...settings,
        defaultModel: "sonnet",
        defaultProvider: "claude",
        defaultEffort: "high",
      },
    ]);
    const next = yield* client.createThread({ projectId, title: "Next" });
    assert.strictEqual(next.defaultModel, "sonnet");
    assert.deepStrictEqual(next.initialOptions, { model: "sonnet", effort: "high" });
    const codex = yield* client.createThread({ projectId, title: "Codex", provider: "codex" });
    assert.strictEqual(codex.defaultModel, null);
    yield* client.updateProject({
      projectId,
      settings: { defaultModel: { provider: "codex", model: "codex-custom" } },
    });
    const changed = (yield* client.listProjects())[0];
    assert.strictEqual(changed?.defaultEffort, null);
    assert.strictEqual(changed?.defaultProvider, "codex");
    const selected = yield* client.createThread({
      projectId,
      title: "Selected",
    });
    assert.strictEqual(selected.provider, "codex");
    assert.strictEqual(selected.defaultModel, "codex-custom");
    const emoji = { kind: "emoji", value: "👩🏽‍💻" } as const;
    yield* client.updateProject({ projectId, settings: { icon: emoji } });
    assert.deepStrictEqual((yield* client.listProjects())[0]?.icon, emoji);
    const logo = {
      kind: "logo",
      src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAnSURBVHhe7cEBDQAAAMKg909tDjegAAAAAAAAAAAAAAAAAAAAgHcDQEAAAVkKewwAAAAASUVORK5CYII=",
    } as const;
    yield* client.updateProject({ projectId, settings: { icon: logo } });
    assert.deepStrictEqual((yield* client.listProjects())[0]?.icon, logo);
    yield* client.updateProject({
      projectId,
      settings: {
        name: project.name,
        icon: project.icon,
        defaultModel: null,
      },
    });
    assert.deepStrictEqual(yield* client.listProjects(), [project]);
    const threads = yield* client.listThreads({ projectId });
    assert.deepStrictEqual(
      threads.find((t) => t.id === first.id),
      first,
    );
    assert.deepStrictEqual(
      threads.find((t) => t.id === next.id),
      next,
    );
    yield* Effect.flip(client.updateProject({ projectId, settings: {} }));
    yield* Effect.flip(client.updateProject({ settings, projectId: ProjectId.make("missing") }));
    assert.deepStrictEqual(yield* client.listProjects(), [project]);
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it("accepts a single emoji including flags, skin tones and joined sequences", () => {
  const valid = Schema.is(ProjectIcon);
  for (const value of ["🚀", "🇧🇴", "☁️", "⚙", "👍🏾", "🧑‍🚀", "1️⃣", "👨‍👩‍👧‍👦"])
    assert.isTrue(valid({ kind: "emoji", value }));
  for (const value of ["", "A", "1", "🇧", "🚀✨", "hello 👋", "🐱‍🐶"])
    assert.isFalse(valid({ kind: "emoji", value }));
});

it("rejects invalid names, model IDs, icon data, external logos and oversized images", () => {
  for (const settings of [
    { name: "" },
    { name: "   " },
    { name: " Sky" },
    { name: "x".repeat(256) },
    { defaultModel: { provider: "claude", model: "bad model" } },
    { defaultModel: { provider: "codex", model: "custom", effort: "unknown" } },
  ])
    assert.isFalse(Schema.is(ProjectSettings)(settings));
  const valid = Schema.is(ProjectIcon);
  assert.isTrue(valid({ kind: "lucide", name: "Rocket" }));
  assert.isFalse(valid({ kind: "lucide", name: "../unknown" }));
  assert.isFalse(valid({ kind: "lucide", name: "Box", color: "url(https://example.com)" }));
  for (const src of [
    "https://example.com/image.png",
    "data:image/svg+xml;base64,AAAA",
    "data:image/png;base64,broken",
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABA" + "A".repeat(32768),
  ])
    assert.isFalse(valid({ kind: "logo", src }));
});
