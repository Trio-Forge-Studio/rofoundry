import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assert, it } from "@effect/vitest";
import { ProjectId, type Thread, ThreadError, ThreadId } from "@rofoundry/contracts";
import { sql } from "drizzle-orm";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as Database from "../persistence/Database.ts";
import { projects, threads, turns } from "../persistence/schema.ts";
import { launchGuard, make, type Services } from "./Threads.ts";
import * as TurnImages from "./TurnImages.ts";

const database = Database.layer({
  filename: ":memory:",
  migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
});
const projectId = ProjectId.make("game");
const game = Effect.gen(function* () {
  const db = yield* Database.Database;
  yield* db
    .insert(projects)
    .values({ id: projectId, name: "Game", folder: "game", createdAt: "0" });
  return db;
});

const services: Services = {
  create: (_, id, title) => Effect.succeed({ folder: id, branch: title, baseCommit: "base" }),
  prepare: () => Effect.void,
  rename: (_, _thread, title, save) => save(title),
  verify: () => Effect.void,
  discard: () => Effect.void,
  generateTitle: () => Effect.die("Unexpected title request"),
  run: () => Effect.die("Unexpected turn"),
  images: {
    save: () => Effect.die("Unexpected images"),
    url: () => Effect.die("Unexpected image read"),
  },
};
/** The threads without the time of their last turn, which changes when a turn ends. */
const undated = (listed: readonly Thread[]) =>
  listed.map(({ activeAt: _activeAt, ...thread }) => thread);
const snapshot = <A, E>(stream: Stream.Stream<A, E>) =>
  stream.pipe(Stream.runHead, Effect.map(Option.getOrThrow));

it.effect(
  "pause drains a turn and preserves its provider session across restart without replay",
  () =>
    Effect.gen(function* () {
      yield* game;
      const calls: string[] = [];
      const stopped: string[] = [];
      const canLaunch = yield* launchGuard;
      const agent: Services = {
        ...services,
        run: ({ sessionId, prompt, emit, ask, onSession }) =>
          Effect.gen(function* () {
            calls.push(prompt);
            if (prompt === "build") {
              onSession?.("saved");
              emit({ kind: "assistant", text: "started" });
              yield* Effect.promise((signal) => ask({ tool: "Edit", description: "HUD" }, signal));
              return yield* Effect.never;
            }
            emit({ kind: "assistant", text: sessionId ?? "different thread" });
            return sessionId;
          }),
      };
      const hub = yield* make(agent, undefined, undefined, (id) =>
        Effect.sync(() => {
          stopped.push(id);
        }),
      );
      const { id: threadId } = yield* hub.createThread({
        projectId,
        title: "Changes",
        provider: "codex",
      });
      const other = yield* hub.createThread({ projectId, title: "Untouched" });
      const ref = { threadId };
      yield* hub.sendMessage({ ...ref, prompt: "build" });
      const permission = yield* snapshot(
        hub.watchThread(ref).pipe(Stream.filter((s) => !!s.permission)),
      );
      assert.isOk(permission.permission);
      yield* hub.pauseThread(ref);
      assert.deepEqual(stopped, [threadId]);
      yield* Effect.flip(hub.respond({ ...ref, requestId: permission.permission.id, allow: true }));
      assert.include((yield* Effect.flip(canLaunch(threadId))).message, "paused");
      assert.equal(
        (yield* hub.agents.listAgents(projectId)).find((item) => item.threadId === threadId)
          ?.status,
        "paused",
      );
      assert.include(
        (yield* Effect.flip(hub.agents.sendFromThread(projectId, other.id, threadId, "wake")))
          .message,
        "paused",
      );
      yield* canLaunch(other.id);
      const next = yield* make(agent);
      const rows = yield* snapshot(next.watchThreads({ projectId }));
      assert.isTrue(rows.find((t) => t.id === threadId)?.paused);
      assert.isFalse(rows.find((t) => t.id === other.id)?.paused);
      const saved = yield* snapshot(next.watchThread(ref));
      assert.isNull(saved.permission);
      assert.isFalse(saved.running);
      assert.deepEqual(
        saved.messages.map((m) => m.text),
        ["build", "started", "Turn stopped."],
      );
      assert.include(
        (yield* Effect.flip(next.sendMessage({ ...ref, prompt: "blocked" }))).message,
        "paused",
      );
      yield* next.resumeThread(ref);
      yield* next.resumeThread(ref);
      yield* canLaunch(threadId);
      assert.deepEqual(calls, ["build"]);
      yield* next.sendMessage({ ...ref, prompt: "continue" });
      const done = yield* snapshot(next.watchThread(ref).pipe(Stream.filter((s) => !s.running)));
      assert.equal(done.messages.at(-1)?.text, "saved");
      assert.deepEqual(calls, ["build", "continue"]);
    }).pipe(Effect.provide(database)),
);

type LiveTurn = Parameters<Services["run"]>[0];

it.effect("counts thread activity and alerts only for approvals and settled top-level turns", () =>
  Effect.gen(function* () {
    const db = yield* game;
    const other = ProjectId.make("other");
    yield* db
      .insert(projects)
      .values({ id: other, name: "Other", folder: "other", createdAt: "0" });
    const hub = yield* make({
      ...services,
      generateTitle: () => Effect.succeed("Child"),
      run: ({ prompt, ask }) => {
        if (prompt === "fail") return Effect.fail(new ThreadError({ reason: "Failed" }));
        if (prompt === "approve") void ask({ tool: "Edit", description: "pending" });
        return prompt === "work" || prompt === "approve" ? Effect.never : Effect.succeed("session");
      },
    });
    const parent = yield* hub.createThread({ projectId, title: "Parent" });
    const peer = yield* hub.createThread({ projectId: other, title: "Peer" });
    const alerts = yield* Stream.toQueue(hub.watchThreadAlerts(), { capacity: 8 });
    const activity = snapshot(hub.watchThreadActivity());
    const idle = snapshot(
      hub.watchThread({ threadId: parent.id }).pipe(Stream.filter((state) => !state.running)),
    );
    assert.deepStrictEqual((yield* activity).projects, {});
    yield* hub.sendMessage({ threadId: parent.id, prompt: "finish" });
    yield* idle;
    const alert = { threadId: parent.id, projectId, title: parent.title };
    assert.deepStrictEqual(yield* Queue.take(alerts), { ...alert, kind: "done" });
    assert.strictEqual((yield* hub.agents.listAgents(projectId))[0]?.status, "idle");
    yield* hub.agents.launch(
      { projectId, prompt: "work", provider: "codex" },
      { senderThreadId: parent.id, parentThreadId: parent.id },
    );
    yield* hub.sendMessage({ threadId: peer.id, prompt: "approve" });
    yield* snapshot(
      hub.watchThread({ threadId: peer.id }).pipe(Stream.filter((state) => !!state.permission)),
    );
    assert.deepStrictEqual(yield* Queue.take(alerts), {
      threadId: peer.id,
      projectId: other,
      title: peer.title,
      kind: "waiting",
    });
    assert.deepStrictEqual((yield* activity).projects, {
      [projectId]: { working: 1, waiting: 0, done: 1, failed: 0 },
      [other]: { working: 0, waiting: 1, done: 0, failed: 0 },
    });
    yield* hub.sendMessage({ threadId: parent.id, prompt: "work" });
    assert.deepStrictEqual((yield* activity).projects[projectId], {
      working: 2,
      waiting: 0,
      done: 0,
      failed: 0,
    });
    yield* hub.interrupt({ threadId: parent.id });
    yield* idle;
    assert.deepStrictEqual((yield* activity).projects[projectId], {
      working: 1,
      waiting: 0,
      done: 0,
      failed: 0,
    });
    yield* hub.sendMessage({ threadId: parent.id, prompt: "fail" });
    assert.deepStrictEqual(yield* Queue.take(alerts), { ...alert, kind: "failed" });
    yield* idle;
    assert.deepStrictEqual((yield* activity).projects[projectId], {
      working: 1,
      waiting: 0,
      done: 0,
      failed: 1,
    });
    yield* hub.agents.launch(
      { projectId, prompt: "finish", provider: "codex" },
      { senderThreadId: parent.id, parentThreadId: parent.id },
    );
    assert.deepStrictEqual(yield* Queue.take(alerts), { ...alert, kind: "done" });
  }).pipe(Effect.provide(database)),
);

it.effect("keeps how a turn ended across a restart until the user sees the thread", () =>
  Effect.gen(function* () {
    yield* game;
    const session = <A>(use: (hub: Effect.Success<ReturnType<typeof make>>) => A) =>
      make({
        ...services,
        generateTitle: () => Effect.succeed("Child"),
        run: ({ prompt, onTool, emit, ask }) => {
          if (prompt === "ask") {
            void ask({ tool: "Bash", description: "wally install" });
            return Effect.never;
          }
          if (prompt === "fail") return Effect.fail(new ThreadError({ reason: "Failed" }));
          onTool?.({ type: "tool", id: "1", tool: "Bash", detail: "wally install\nmore" });
          if (prompt === "work") return Effect.never;
          for (const text of ["a.luau", "b.luau", "a.luau"]) emit({ kind: "file", text });
          return Effect.succeed("session");
        },
      }).pipe(Effect.map(use));
    const ids = yield* Effect.gen(function* () {
      const hub = yield* session((value) => value);
      const start = Effect.fnUntraced(function* (title: string, prompt: string) {
        const { id, activeAt } = yield* hub.createThread({ projectId, title });
        assert.isNotOk(activeAt);
        yield* hub.sendMessage({ threadId: id, prompt });
        return id;
      });
      const [done, failed, seen] = [
        yield* start("Done", "finish"),
        yield* start("Failed", "fail"),
        yield* start("Seen", "finish"),
      ];
      for (const threadId of [done, failed, seen])
        yield* snapshot(hub.watchThread({ threadId }).pipe(Stream.filter((s) => !s.running)));
      const busy = yield* start("Busy", "work");
      yield* hub.markThreadSeen({ threadId: seen });
      yield* hub.markThreadSeen({ threadId: busy });
      const working = hub
        .watchThreadActivity()
        .pipe(Stream.filter(({ threads: states }) => !!states[busy]?.tool));
      assert.deepStrictEqual((yield* snapshot(working)).threads, {
        [done]: { status: "done", files: 2 },
        [failed]: { status: "failed" },
        [busy]: { status: "working", tool: { name: "Bash", detail: "wally install" } },
      });
      yield* hub.interrupt({ threadId: busy });
      yield* snapshot(hub.watchThread({ threadId: busy }).pipe(Stream.filter((s) => !s.running)));
      const asking = yield* start("Asking", "ask");
      yield* snapshot(
        hub.watchThread({ threadId: asking }).pipe(Stream.filter((s) => !!s.permission)),
      );
      return { done, failed, asking };
    }).pipe(Effect.scoped);
    const hub = yield* session((value) => value);
    assert.deepStrictEqual(yield* snapshot(hub.watchThreadActivity()), {
      threads: {
        [ids.done]: { status: "done" },
        [ids.failed]: { status: "failed" },
        [ids.asking]: { status: "failed" },
      },
      projects: { [projectId]: { working: 0, waiting: 0, done: 1, failed: 2 } },
    });
    assert.isTrue((yield* hub.listThreads({ projectId })).every(({ activeAt }) => !!activeAt));
  }).pipe(Effect.provide(database)),
);

it.effect("a request that a subagent loses when the hub stops leaves its thread to the user", () =>
  Effect.gen(function* () {
    yield* game;
    const run = ({ prompt, ask }: LiveTurn) => {
      if (prompt !== "ask") return Effect.succeed("session");
      void ask({ tool: "Bash", description: "wally install" });
      return Effect.never;
    };
    const open = make({ ...services, generateTitle: () => Effect.succeed("Child"), run });
    const parent = yield* Effect.gen(function* () {
      const hub = yield* open;
      const { id } = yield* hub.createThread({ projectId, title: "Parent" });
      const child = yield* hub.agents.launch(
        { projectId, prompt: "ask", provider: "codex" },
        { senderThreadId: id, parentThreadId: id },
      );
      yield* snapshot(
        hub.watchThread({ threadId: child.id }).pipe(Stream.filter((s) => !!s.permission)),
      );
      return id;
    }).pipe(Effect.scoped);
    const hub = yield* open;
    assert.deepStrictEqual((yield* snapshot(hub.watchThreadActivity())).threads, {
      [parent]: { status: "failed" },
    });
  }).pipe(Effect.provide(database)),
);

it.effect("work cut off by a stop that nothing continues leaves its thread to the user", () =>
  Effect.gen(function* () {
    yield* game;
    const off = yield* interruptedThread((_, hub) => hub.syncRestarts(false));
    const continued = yield* interruptedThread();
    const hub = yield* make(services);
    assert.deepStrictEqual((yield* snapshot(hub.watchThreadActivity())).threads, {
      [off]: { status: "failed" },
    });
    yield* hub.syncRestarts(false);
    assert.deepStrictEqual((yield* snapshot(hub.watchThreadActivity())).threads, {
      [off]: { status: "failed" },
      [continued]: { status: "failed" },
    });
  }).pipe(Effect.provide(database)),
);

const interruptedThread = (
  beforeShutdown?: (
    input: LiveTurn,
    hub: Effect.Success<ReturnType<typeof make>>,
  ) => Effect.Effect<unknown, Error>,
  accepted = true,
) =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<LiveTurn>();
    const hub = yield* make({
      ...services,
      generateTitle: () => Effect.succeed("Restart"),
      run: (input) => Deferred.succeed(started, input).pipe(Effect.andThen(Effect.never)),
    });
    const thread = yield* hub.startThread({
      projectId,
      provider: "codex",
      prompt: "Original request",
      mode: "acceptEdits",
      model: "selected",
      effort: "high",
      fast: true,
    });
    const input = yield* Deferred.await(started);
    if (accepted) input.onSession?.("native");
    input.emit({ kind: "assistant", text: "partial" });
    if (beforeShutdown) yield* beforeShutdown(input, hub);
    return thread.id;
  }).pipe(Effect.scoped);

it.effect(
  "continues an accepted first turn once with its partial output, session and options",
  () =>
    Effect.gen(function* () {
      const db = yield* game;
      const threadId = yield* interruptedThread();
      const calls: LiveTurn[] = [];
      const started = yield* Deferred.make<void>();
      let verified = 0;
      const reopen = () =>
        make({
          ...services,
          verify: () =>
            Effect.sync(() => {
              verified++;
            }),
          run: (input) =>
            Effect.sync(() => {
              calls.push(input);
              Deferred.doneUnsafe(started, Effect.void);
              input.onSession?.("native");
            }).pipe(Effect.andThen(Effect.never)),
        });
      yield* Effect.gen(function* () {
        const hub = yield* reopen();
        assert.lengthOf(calls, 0);
        yield* hub.syncRestarts(true);
        yield* Deferred.await(started);
        assert.lengthOf(calls, 1);
        const input = calls[0]!;
        assert.strictEqual(input.sessionId, "native");
        assert.strictEqual(input.mode, "acceptEdits");
        assert.strictEqual(input.model, "selected");
        assert.strictEqual(input.effort, "high");
        assert.isTrue(input.fast);
        assert.include(input.prompt, "already took effect");
        assert.notInclude(input.prompt, "Original request");
        assert.strictEqual(verified, 1);
        const chat = yield* snapshot(hub.watchThread({ threadId }));
        assert.deepStrictEqual(
          chat.messages.map((m) => m.text),
          ["Original request", "partial", "Turn stopped.", "Continuing the interrupted turn."],
        );
        yield* hub.interrupt({ threadId });
      }).pipe(Effect.scoped);
      const again = yield* reopen();
      yield* again.syncRestarts(true);
      assert.lengthOf(calls, 1);
      const rows = yield* db.select().from(turns);
      assert.lengthOf(rows, 2);
      assert.strictEqual(rows[1]?.restartOf, rows[0]?.id);
    }).pipe(Effect.provide(database)),
);

it.effect("allows another clean restart but limits a chain to three in five minutes", () =>
  Effect.gen(function* () {
    yield* game;
    const threadId = yield* interruptedThread();
    const calls: LiveTurn[] = [];
    for (let attempt = 1; attempt <= 4; attempt++) {
      yield* Effect.gen(function* () {
        const started = yield* Deferred.make<void>();
        const hub = yield* make({
          ...services,
          run: (input) => {
            calls.push(input);
            input.onSession?.("native");
            return Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never));
          },
        });
        yield* hub.syncRestarts(true);
        assert.strictEqual((yield* snapshot(hub.watchThread({ threadId }))).running, attempt <= 3);
        if (attempt <= 3) yield* Deferred.await(started);
        assert.lengthOf(calls, Math.min(attempt, 3));
        // The thread that no longer continues needs the user.
        assert.strictEqual(
          (yield* snapshot(hub.watchThreadActivity())).threads[threadId]?.status,
          attempt <= 3 ? "working" : "failed",
        );
      }).pipe(Effect.scoped);
    }
    assert.isTrue(calls.every((input) => input.sessionId === "native"));
  }).pipe(Effect.provide(database)),
);

it.effect("a parent's Stop keeps its delegated child from restarting", () =>
  Effect.gen(function* () {
    yield* game;
    const child = yield* Effect.gen(function* () {
      const started = yield* Deferred.make<LiveTurn>();
      const hub = yield* make({
        ...services,
        generateTitle: () => Effect.succeed("Child"),
        run: (input) => Deferred.succeed(started, input).pipe(Effect.andThen(Effect.never)),
      });
      const parent = yield* hub.createThread({ projectId, title: "Parent" });
      const task = yield* hub.agents.launch(
        { projectId, prompt: "Task", provider: "claude" },
        { senderThreadId: parent.id, parentThreadId: parent.id },
      );
      (yield* Deferred.await(started)).onSession?.("child");
      yield* hub.interrupt({ threadId: parent.id });
      return task;
    }).pipe(Effect.scoped);
    const hub = yield* make(services);
    yield* hub.syncRestarts(true);
    const chat = yield* snapshot(hub.watchThread({ threadId: child.id }));
    assert.isFalse(chat.running);
    assert.deepStrictEqual(
      chat.messages.map((m) => m.text),
      ["Task", "Turn stopped."],
    );
  }).pipe(Effect.provide(database)),
);

it.effect("never resumes stopped, blocked, failed, settled, disabled or unaccepted work", () =>
  Effect.gen(function* () {
    const db = yield* game;
    yield* interruptedThread((_, hub) => hub.syncRestarts(false));
    yield* interruptedThread(undefined, false);
    yield* interruptedThread((input, hub) => hub.interrupt({ threadId: input.thread.id }));
    yield* interruptedThread((input) =>
      Effect.sync(() => {
        void input.ask({ tool: "Edit", description: "pending" });
      }),
    );
    yield* interruptedThread((input) =>
      Effect.sync(() => input.emit({ kind: "error", text: "failed" })),
    );
    yield* interruptedThread((input) => Effect.sync(() => input.onSettled?.()));
    const threadId = yield* interruptedThread();
    yield* db
      .insert(turns)
      .values({ id: randomUUID(), threadId, prompt: "crash", sessionId: "old", createdAt: "0" });
    let attempts = 0;
    const hub = yield* make(services, () => {
      attempts++;
      return false;
    });
    yield* hub.syncRestarts(true);
    assert.strictEqual(attempts, 1);
    const again = yield* make(services);
    yield* again.syncRestarts(true);
    assert.lengthOf(yield* db.select().from(turns), 8);
  }).pipe(Effect.provide(database)),
);

it.effect(
  "continues the active child, drops queued messages and wakes its parent exactly once",
  () =>
    Effect.gen(function* () {
      yield* game;
      const { parent: owner, child: delegate } = yield* Effect.gen(function* () {
        const started = yield* Deferred.make<LiveTurn>();
        const hub = yield* make({
          ...services,
          generateTitle: () => Effect.succeed("Child"),
          run: (input) => Deferred.succeed(started, input).pipe(Effect.andThen(Effect.never)),
        });
        const parent = yield* hub.createThread({ projectId, title: "Parent" });
        const child = yield* hub.agents.launch(
          { projectId, prompt: "Task", provider: "claude" },
          { senderThreadId: parent.id, parentThreadId: parent.id },
        );
        const turn = yield* Deferred.await(started);
        turn.onSession?.("child");
        turn.emit({ kind: "assistant", text: "Partial result" });
        assert.strictEqual(
          yield* hub.agents.sendFromThread(projectId, parent.id, child.id, "Do not replay"),
          "queued",
        );
        return { parent, child };
      }).pipe(Effect.scoped);
      const calls: LiveTurn[] = [];
      const finish = yield* Deferred.make<void>();
      const notified = yield* Deferred.make<void>();
      const hub = yield* make({
        ...services,
        run: (input) =>
          Effect.gen(function* () {
            yield* Deferred.await(finish);
            calls.push(input);
            input.emit({ kind: "assistant", text: "Child result" });
            if (input.thread.id === owner.id) Deferred.doneUnsafe(notified, Effect.void);
            return "session";
          }),
      });
      yield* hub.syncRestarts(true);
      assert.deepStrictEqual(yield* hub.agents.taskStatus(projectId, owner.id, delegate.id), {
        status: "working",
      });
      yield* Deferred.succeed(finish, undefined);
      yield* Deferred.await(notified);
      assert.deepStrictEqual(
        calls.map((c) => c.thread.id),
        [delegate.id, owner.id],
      );
      assert.strictEqual(calls[0]?.sessionId, "child");
      assert.include(calls[1]!.prompt, "Child result");
      assert.deepStrictEqual(yield* hub.agents.taskStatus(projectId, owner.id, delegate.id), {
        status: "completed",
        result: "Child result",
      });
    }).pipe(Effect.provide(database)),
);

it.effect(
  "a pause can retry failed cleanup and serialize resume without blocking other threads",
  () =>
    Effect.gen(function* () {
      yield* game;
      const entered = yield* Deferred.make<void>();
      const proceed = yield* Deferred.make<void>();
      let attempts = 0;
      const hub = yield* make(services, undefined, undefined, () =>
        Effect.gen(function* () {
          if (++attempts === 1) return yield* new ThreadError({ reason: "close failed" });
          yield* Deferred.succeed(entered, undefined);
          return yield* Deferred.await(proceed);
        }),
      );
      const { id: threadId } = yield* hub.createThread({ projectId, title: "Paused" });
      const other = yield* hub.createThread({ projectId, title: "Other" });
      const ref = { threadId };
      const guard = yield* launchGuard;
      assert.equal((yield* Effect.flip(hub.pauseThread(ref))).message, "close failed");
      yield* Effect.flip(guard(threadId));
      yield* Effect.forkScoped(hub.pauseThread(ref));
      yield* Deferred.await(entered);
      const resume = yield* Effect.forkScoped(hub.resumeThread(ref));
      yield* hub.resumeThread({ threadId: other.id });
      yield* Effect.flip(guard(threadId));
      yield* Deferred.succeed(proceed, undefined);
      yield* Fiber.join(resume);
      yield* guard(threadId);
      assert.equal(attempts, 2);
    }).pipe(Effect.provide(database)),
);

it.effect(
  "continues an accepted parent notification without sending the child's report twice",
  () =>
    Effect.gen(function* () {
      yield* game;
      const parent = yield* Effect.gen(function* () {
        const started = yield* Deferred.make<void>();
        const hub = yield* make({
          ...services,
          generateTitle: () => Effect.succeed("Child"),
          run: (input) => {
            if (input.thread.parentThreadId) {
              input.emit({ kind: "assistant", text: "Child result" });
              return Effect.succeed("child");
            }
            input.onSession?.("reading-report");
            return Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never));
          },
        });
        const owner = yield* hub.createThread({ projectId, title: "Parent" });
        yield* hub.agents.launch(
          { projectId, prompt: "Task", provider: "claude" },
          { senderThreadId: owner.id, parentThreadId: owner.id },
        );
        yield* Deferred.await(started);
        return owner;
      }).pipe(Effect.scoped);
      const hub = yield* make({
        ...services,
        run: ({ emit, sessionId }) => {
          emit({ kind: "assistant", text: "Resumed " + sessionId });
          return Effect.succeed(sessionId);
        },
      });
      yield* hub.syncRestarts(true);
      const watch = hub.watchThread({ threadId: parent.id });
      yield* snapshot(watch.pipe(Stream.filter((s) => !s.running)));
      const chat = yield* snapshot(watch);
      assert.lengthOf(
        chat.messages.filter((m) => m.text.includes("Child result")),
        1,
      );
      assert.strictEqual(chat.messages.at(-1)?.text, "Resumed reading-report");
    }).pipe(Effect.provide(database)),
);

it.effect("a resumed parent sees its active child before it can send more work", () =>
  Effect.gen(function* () {
    yield* game;
    const { parentId, childId } = yield* Effect.gen(function* () {
      const started = yield* Queue.unbounded<string>();
      const hub = yield* make({
        ...services,
        generateTitle: () => Effect.succeed("Child"),
        run: ({ onSession, thread }) => {
          onSession?.(thread.id);
          return Queue.offer(started, thread.id).pipe(Effect.andThen(Effect.never));
        },
      });
      const parent = yield* hub.createThread({ projectId, title: "Parent" });
      yield* hub.sendMessage({ threadId: parent.id, prompt: "Coordinate" });
      assert.strictEqual(yield* Queue.take(started), parent.id);
      const child = yield* hub.agents.launch(
        { projectId, prompt: "Task", provider: "codex" },
        { senderThreadId: parent.id, parentThreadId: parent.id },
      );
      assert.strictEqual(yield* Queue.take(started), child.id);
      return { parentId: parent.id, childId: child.id };
    }).pipe(Effect.scoped);
    const delivery = yield* Deferred.make<string>();
    const hub: Effect.Success<ReturnType<typeof make>> = yield* make({
      ...services,
      run: ({ thread }) =>
        thread.id === parentId
          ? hub.agents.sendFromThread(projectId, parentId, childId, "Next step").pipe(
              Effect.flatMap((status) => Deferred.succeed(delivery, status)),
              Effect.andThen(Effect.never),
            )
          : Effect.never,
    });
    yield* hub.syncRestarts(true);
    assert.strictEqual(yield* Deferred.await(delivery), "queued");
  }).pipe(Effect.provide(database)),
);

it.effect("an opt-out, failed verification or disabled model consumes the pending restart", () =>
  Effect.gen(function* () {
    const db = yield* game;
    yield* interruptedThread();
    const disabled = yield* make(services);
    yield* disabled.syncRestarts(false);
    yield* interruptedThread();
    const unverified = yield* make({
      ...services,
      verify: () => Effect.fail(new ThreadError({ reason: "Worktree changed" })),
    });
    yield* unverified.syncRestarts(true);
    yield* interruptedThread();
    const hidden = yield* make(services, () => false);
    yield* hidden.syncRestarts(true);
    const next = yield* make(services);
    yield* next.syncRestarts(true);
    assert.lengthOf(yield* db.select().from(turns), 3);
  }).pipe(Effect.provide(database)),
);

it.effect("the first prompt starts immediately and the title updates once during the turn", () =>
  Effect.gen(function* () {
    yield* game;
    const prompt =
      "  Change\n the  counter to show how many shells each player has collected underwater. ";
    const context: string[][] = [];
    const title = yield* Deferred.make<string>();
    const service = yield* make({
      ...services,
      run: ({ emit, model }) =>
        Effect.sync(() => {
          emit({ kind: "assistant", text: model ?? "default" });
        }).pipe(Effect.andThen(Deferred.await(title)), Effect.as("session")),
      generateTitle: (provider, name, message) => {
        context.push([provider, name, message]);
        return Deferred.await(title);
      },
    });
    const snapshots = yield* Stream.toQueue(service.watchThreads({ projectId }), { capacity: 1 });
    assert.deepStrictEqual(yield* Queue.take(snapshots), []);
    const first = yield* service.startThread({
      projectId,
      provider: "codex",
      prompt,
      model: "selected",
    });
    const threadId = first.id;
    assert.strictEqual(first.branch, "thread");
    assert.strictEqual(
      first.title,
      "Change the counter to show how many shells each player has collected…",
    );
    assert.deepStrictEqual(yield* Queue.take(snapshots), [first]);
    const watch = service.watchThread({ threadId });
    yield* watch.pipe(
      Stream.filter((change) => change.messages.some((message) => message.kind === "assistant")),
      Stream.runHead,
    );
    const active = yield* snapshot(watch);
    assert.isTrue(active.running);
    assert.deepStrictEqual(
      active.messages.map((message) => message.text),
      [prompt, "selected"],
    );
    yield* Deferred.succeed(title, "  Counter\nupdates ");
    const rows = service
      .watchThreads({ projectId })
      .pipe(Stream.filter(([row]) => row?.title === "Counter updates"));
    const renamed = [{ ...first, title: "Counter updates", branch: "Counter updates" }];
    assert.deepStrictEqual(undated(yield* snapshot(rows)), undated(renamed));
    const idle = watch.pipe(
      Stream.filter((state) => !state.running),
      Stream.runHead,
    );
    yield* idle;
    yield* service.sendMessage({ threadId, prompt: "Next" });
    const accepted = yield* snapshot(watch);
    assert.deepStrictEqual(
      accepted.messages.filter(({ kind }) => kind === "user").map(({ text }) => text),
      [prompt, "Next"],
    );
    yield* idle;
    const reopened = yield* make(services);
    const restored = yield* snapshot(reopened.watchThread({ threadId }));
    assert.deepStrictEqual(
      restored.messages.map((message) => message.text),
      [prompt, "selected", "Next", "default"],
    );
    assert.deepStrictEqual(
      undated(yield* snapshot(reopened.watchThreads({ projectId }))),
      undated(renamed),
    );
    assert.deepStrictEqual(context, [["codex", "Game", prompt]]);
  }).pipe(Effect.provide(database)),
);

it.effect("images sent with a prompt reach the agent and stay with the saved message", () =>
  Effect.gen(function* () {
    const db = yield* game;
    const home = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "rofoundry-images-"))),
      (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
    );
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const thumbnail = Buffer.from("RIFF\0\0\0\0WEBPVP8 ").toString("base64");
    const upload = { name: "bug.png", data: png, thumbnail };
    const seen: LiveTurn[] = [];
    const release = yield* Deferred.make<void>();
    const agent: Services = {
      ...services,
      images: TurnImages.make(home),
      generateTitle: () => Effect.succeed("Fix the bug"),
      run: (input) =>
        Effect.sync(() => seen.push(input)).pipe(
          Effect.andThen(seen.length ? Deferred.await(release) : Effect.void),
          Effect.as("session"),
        ),
    };
    const hub = yield* make(agent);
    const thread = yield* hub.startThread({
      projectId,
      provider: "claude",
      prompt: "What is wrong here?",
      images: [upload],
    });
    const threadId = thread.id;
    const watch = hub.watchThread({ threadId });
    const idle = watch.pipe(
      Stream.filter((state) => !state.running),
      Stream.runHead,
    );
    yield* idle;
    const [first] = (yield* snapshot(watch)).messages;
    assert.strictEqual(first?.images?.length, 1);
    const stored = first!.images![0]!;
    assert.deepStrictEqual(
      { name: stored.name, mimeType: stored.mimeType },
      { name: "bug.png", mimeType: "image/png" },
    );
    assert.deepStrictEqual(seen[0]?.images, [stored]);
    const imageId = stored.id;
    assert.strictEqual(yield* hub.turnImage({ threadId, imageId }), "data:image/png;base64," + png);
    assert.strictEqual(
      yield* hub.turnImage({ threadId, imageId, thumbnail: true }),
      "data:image/webp;base64," + thumbnail,
    );
    // The thread's saved settings never hold the image bytes.
    const [row] = yield* db.select({ preset: threads.initialOptions }).from(threads);
    assert.notInclude(JSON.stringify(row), png);

    // The first image is already stored and comes twice in this message. Its file is reused.
    const second = {
      name: "second.png",
      data: Buffer.concat([Buffer.from(png, "base64"), Buffer.alloc(1)]).toString("base64"),
    };
    yield* hub.sendMessage({ threadId, prompt: "And this one?", images: [upload, second, upload] });
    const refused = yield* Effect.flip(
      hub.sendMessage({ threadId, prompt: "Too early", images: [upload] }),
    );
    assert.strictEqual(refused.reason, "Wait for this turn to finish or stop it first.");
    const files = () => Effect.promise(() => readdir(join(home, "attachments", threadId)));
    // A refused turn leaves the stored files alone: an earlier message shows them.
    assert.strictEqual((yield* files()).length, 3);
    yield* Deferred.succeed(release, undefined);
    yield* idle;

    const reopened = yield* make(agent);
    const restored = yield* snapshot(reopened.watchThread({ threadId }));
    const sent = restored.messages.filter(({ kind }) => kind === "user");
    assert.deepStrictEqual(
      sent.map(({ text, images }) => [text, images?.length]),
      [
        ["What is wrong here?", 1],
        ["And this one?", 2],
      ],
    );
    assert.deepStrictEqual(sent[0]?.images, [stored]);
    assert.deepStrictEqual(sent[1]?.images?.[0], stored);
    assert.strictEqual(sent[1]?.images?.[1]?.name, "second.png");
    assert.deepStrictEqual(
      (yield* files()).toSorted(),
      [imageId, imageId.replace(".png", ".thumb"), sent[1]!.images![1]!.id].toSorted(),
    );
    const other = yield* reopened.createThread({ projectId, title: "Other" });
    yield* Effect.flip(reopened.turnImage({ threadId: other.id, imageId: stored.id }));
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.effect("a first message without text starts a thread named after what it holds", () =>
  Effect.gen(function* () {
    yield* game;
    const home = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "rofoundry-images-"))),
      (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
    );
    const data =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const named: Array<Parameters<Services["generateTitle"]>> = [];
    const seen: LiveTurn[] = [];
    const hub = yield* make({
      ...services,
      images: TurnImages.make(home),
      generateTitle: (...request) => {
        named.push(request);
        return Effect.succeed("Broken shop menu");
      },
      run: (input) => Effect.sync(() => seen.push(input)).pipe(Effect.as("session")),
    });
    const input = { projectId, provider: "claude", prompt: "" } as const;
    const blank = yield* Effect.flip(hub.startThread({ ...input, prompt: " \n", images: [] }));
    assert.strictEqual(blank.reason, "Enter a message.");

    const shot = yield* hub.startThread({ ...input, images: [{ name: "shop.png", data }] });
    assert.strictEqual(shot.title, "shop.png");
    yield* hub.watchThreads({ projectId }).pipe(
      Stream.filter((rows) => rows.some(({ title }) => title === "Broken shop menu")),
      Stream.runHead,
    );
    const [, , , , , attached] = named[0]!;
    assert.strictEqual(attached?.threadId, shot.id);
    assert.deepStrictEqual(attached?.images, seen[0]?.images);

    // A file's name needs no model.
    const path = join(home, "notes.md");
    yield* Effect.promise(() => writeFile(path, "notes"));
    const notes = yield* hub.startThread({ ...input, files: [{ kind: "file", path }] });
    assert.strictEqual(notes.title, "notes.md");
    assert.lengthOf(named, 1);
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.effect("the first turn saves only the chosen settings alongside the thread", () =>
  Effect.gen(function* () {
    const db = yield* game;
    const settings = { mode: "acceptEdits", effort: "high", model: "selected" } as const;
    const service = yield* make({
      ...services,
      generateTitle: () => Effect.succeed("Review score"),
      run: ({ emit, mode, suggestion }) =>
        Effect.sync(() => {
          emit({ kind: "assistant", text: mode ?? "unset" });
          suggestion?.publish("Check the score");
          return undefined;
        }),
    });
    const thread = yield* service.startThread({
      projectId,
      prompt: "Check the HUD.",
      provider: "codex",
      ...settings,
      suggestNextPrompt: true,
    });
    const [saved] = yield* service.listThreads({ projectId });
    assert.deepStrictEqual(saved?.initialOptions, settings);
    const watch = service.watchThread({ threadId: thread.id });
    const idle = yield* snapshot(watch.pipe(Stream.filter((state) => !state.running)));
    const [turn] = yield* db.select().from(turns);
    assert.deepStrictEqual(turn?.options, settings);
    assert.deepStrictEqual(idle.suggestion, { turnId: turn?.id, text: "Check the score" });
    const reopened = yield* make(services);
    const chat = yield* snapshot(reopened.watchThread({ threadId: thread.id }));
    assert.isUndefined(chat.suggestion);
    assert.deepStrictEqual(
      chat.messages.map(({ text }) => text),
      ["Check the HUD.", "acceptEdits"],
    );
  }).pipe(Effect.provide(database)),
);

it.effect("a failed title request keeps a short fallback and the complete first prompt", () =>
  Effect.gen(function* () {
    yield* game;
    const failed = yield* Deferred.make<void>();
    const service = yield* make({
      ...services,
      generateTitle: () =>
        Effect.fail(new ThreadError({ reason: "offline" })).pipe(
          Effect.ensuring(Deferred.succeed(failed, undefined)),
        ),
      run: () => Effect.undefined,
    });
    const prompt = "Make " + "🧱".repeat(100) + " more".repeat(100);
    const first = yield* service.startThread({ projectId, provider: "codex", prompt });
    yield* Deferred.await(failed);
    assert.strictEqual(first.branch, "thread");
    assert.strictEqual(first.title, "Make " + "🧱".repeat(66) + "…");
    assert.deepStrictEqual(
      undated(yield* snapshot(service.watchThreads({ projectId }))),
      undated([first]),
    );
    const watch = service.watchThread({ threadId: first.id });
    yield* watch.pipe(
      Stream.filter((state) => !state.running),
      Stream.runHead,
    );
    assert.deepStrictEqual(
      (yield* snapshot(watch)).messages.map((message) => message.text),
      [prompt],
    );
  }).pipe(Effect.provide(database)),
);

it.effect(
  "a thread opens before its tools install, and a later turn finishes a stopped install",
  () =>
    Effect.gen(function* () {
      yield* game;
      const attempts: string[] = [];
      const prompts: string[] = [];
      const installing = yield* Deferred.make<void>();
      const answer = yield* Deferred.make<void>();
      const hub = yield* make({
        ...services,
        generateTitle: () => Effect.succeed("Lobby"),
        prepare: ({ id }) =>
          Effect.suspend(() => {
            attempts.push(id);
            if (attempts.length === 1)
              return Deferred.succeed(installing, undefined).pipe(Effect.andThen(Effect.never));
            return attempts.length === 2
              ? Effect.fail(new ThreadError({ reason: "offline" }))
              : Effect.void;
          }),
        run: ({ prompt, onStartup }) =>
          Effect.gen(function* () {
            prompts.push(prompt);
            yield* Deferred.await(answer);
            onStartup?.(undefined);
            return yield* Effect.never;
          }),
      });
      const { id: threadId } = yield* hub.startThread({
        projectId,
        provider: "claude",
        prompt: "a",
      });
      const watch = hub.watchThread({ threadId });
      const step = (startup: string | undefined) =>
        snapshot(watch.pipe(Stream.filter((state) => state.running && state.startup === startup)));
      const idle = snapshot(watch.pipe(Stream.filter((state) => !state.running)));

      yield* Deferred.await(installing);
      assert.deepEqual(
        (yield* step("workspace")).messages.map(({ text }) => text),
        ["a"],
      );
      yield* hub.sendMessage({ threadId, prompt: "queued", followUp: "steer" });
      const [queued] = (yield* snapshot(watch)).queued;
      assert.equal(queued?.prompt, "queued");
      yield* hub.removeQueuedMessage({ threadId, id: queued!.id });
      yield* hub.interrupt({ threadId });
      assert.isUndefined((yield* idle).startup);

      yield* hub.sendMessage({ threadId, prompt: "b" });
      assert.equal((yield* idle).messages.at(-1)?.text, "offline");
      assert.deepEqual(prompts, []);

      yield* hub.sendMessage({ threadId, prompt: "c" });
      yield* step("agent");
      yield* Deferred.succeed(answer, undefined);
      yield* step(undefined);
      yield* hub.interrupt({ threadId });
      yield* idle;
      yield* hub.sendMessage({ threadId, prompt: "d" });
      yield* step(undefined);
      assert.deepEqual(prompts, ["c", "d"]);
      assert.deepEqual(attempts, [threadId, threadId, threadId]);
    }).pipe(Effect.provide(database)),
);

it.effect("blank prompts, failed ownership checks and failed first inserts leave no thread", () =>
  Effect.gen(function* () {
    const db = yield* game;
    const created: ThreadId[] = [];
    const discarded: ThreadId[] = [];
    const service = yield* make({
      ...services,
      create: (project, id, title) => {
        created.push(id);
        return services.create(project, id, title);
      },
      verify: () =>
        created.length === 1
          ? Effect.fail(new ThreadError({ reason: "wrong owner" }))
          : Effect.void,
      discard: (_, id) => Effect.sync(() => discarded.push(id)),
    });
    const fail = (prompt: string) =>
      Effect.flip(service.startThread({ projectId, provider: "codex", prompt }));
    assert.instanceOf(yield* fail(" \n "), ThreadError);
    assert.isEmpty(created);
    assert.strictEqual((yield* fail("First")).reason, "wrong owner");
    yield* db.run(sql`CREATE TRIGGER reject_turn BEFORE INSERT ON turns
      BEGIN SELECT RAISE(ABORT, 'rejected'); END`);
    assert.instanceOf(yield* fail("Second"), ThreadError);
    assert.lengthOf(created, 2);
    assert.deepStrictEqual(discarded, created);
    assert.deepStrictEqual(yield* snapshot(service.watchThreads({ projectId })), []);
  }).pipe(Effect.provide(database)),
);

const setup = Effect.gen(function* () {
  const db = yield* game;
  const threadId = ThreadId.make(randomUUID());
  yield* db.insert(threads).values({
    id: threadId,
    projectId,
    title: "Test",
    folder: "tree",
    branch: "test",
    baseCommit: "base",
    createdAt: "0",
  });
  const service = yield* make({
    ...services,
    run: ({ emit, sessionId, ask }) =>
      Effect.promise(async () => {
        if (await ask({ tool: "Edit", description: "config" }))
          emit({ kind: "assistant", text: sessionId ?? "first" });
        return "resumed";
      }),
  });
  const watch = service.watchThread({ threadId });
  const read = watch.pipe(Stream.runHead, Effect.map(Option.getOrThrow));
  return { db, threadId, service, watch, read };
});

it.effect("a turn outlives its viewers and reopens with the same IDs and provider session", () =>
  Effect.gen(function* () {
    const { service, threadId, watch, read } = yield* setup;
    for (const text of ["first", "resumed"]) {
      yield* service.sendMessage({ threadId, prompt: "Edit" });
      yield* watch.pipe(
        Stream.filter((state) => !!state.permission),
        Stream.runHead,
      );
      const pending = yield* read;
      assert.isDefined(pending.permission?.id);
      yield* Effect.flip(service.sendMessage({ threadId, prompt: "race" }));
      yield* service.respond({ threadId, requestId: pending.permission.id, allow: true });
      yield* watch.pipe(
        Stream.filter((state) => !state.running),
        Stream.runHead,
      );
      const restored = yield* read;
      assert.equal(restored.messages.at(-1)?.text, text);
      assert.equal(restored.messages.at(-2)?.id, pending.messages.at(-1)?.id);
      assert.deepStrictEqual(restored.messages.slice(0, -1), pending.messages);
    }
  }).pipe(Effect.provide(database)),
);

it.effect("closed threads reload from storage, but idle controls never need the transcript", () =>
  Effect.gen(function* () {
    const { db, threadId, service, read } = yield* setup;
    assert.deepStrictEqual((yield* read).messages, []);
    yield* db
      .insert(turns)
      .values({ id: randomUUID(), threadId, prompt: "old", createdAt: "1", result: "invalid" });
    yield* service.interrupt({ threadId });
    const expired = yield* Effect.flip(
      service.respond({ threadId, requestId: "old", allow: false }),
    );
    assert.match(expired.reason, /expired/);
    assert.match((yield* Effect.flip(read)).reason, /read or save/);
    yield* db.update(turns).set({ result: "[]" });
    assert.equal((yield* read).messages[0]?.text, "old");
    const missing = yield* Effect.flip(
      service.interrupt({ threadId: ThreadId.make(randomUUID()) }),
    );
    assert.match(missing.reason, /no longer exists/);
  }).pipe(Effect.provide(database)),
);

it.effect("earlier usage excludes the visible page", () =>
  Effect.gen(function* () {
    const { db, threadId, read } = yield* setup;
    const usage = { input: 10, cached: 2, written: 3, output: 4 };
    const results = [
      [
        {
          id: "priced",
          kind: "usage",
          text: "Turn usage",
          usage: { ...usage, usd: 0.5, ms: 2000 },
        },
      ],
      [{ id: "unpriced", kind: "usage", text: "Turn usage", usage }],
      [{ id: "visible", kind: "usage", text: "Turn usage", usage: { ...usage, usd: 1 } }],
      ...Array.from({ length: 19 }, () => []),
    ];
    yield* db.insert(turns).values(
      results.map((messages, i) => ({
        id: randomUUID(),
        threadId,
        prompt: String(i),
        createdAt: "1",
        result: JSON.stringify(messages),
      })),
    );
    const latest = yield* read;
    assert.isTrue(latest.messages.some((message) => message.id === "visible"));
    assert.deepEqual(latest.earlierUsage, {
      input: 20,
      cached: 4,
      written: 6,
      output: 8,
      usd: 0.5,
      ms: 2000,
      timedOutput: 4,
      tokenTurns: 2,
      costTurns: 1,
    });
  }).pipe(Effect.provide(database)),
);

it.effect(
  "earlier pages stay ordered across timestamp ties, new turns and session resumption",
  () =>
    Effect.gen(function* () {
      const { db, threadId, service, read, watch } = yield* setup;
      const rows = Array.from({ length: 47 }, (_, i) => ({
        id: randomUUID(),
        threadId,
        prompt: String(i),
        createdAt: "1",
        result: "[]",
        sessionId: i === 0 ? "previous session" : null,
      }));
      yield* db.insert(turns).values(rows);
      const latest = yield* read;
      assert.isNotNull(latest.before);
      assert.equal(latest.messages.at(-1)?.text, "46");
      yield* service.sendMessage({ threadId, prompt: "Next" });
      const [request] = yield* watch.pipe(
        Stream.filter((state) => !!state.permission),
        Stream.take(1),
        Stream.runCollect,
      );
      yield* service.respond({ threadId, requestId: request!.permission!.id, allow: true });
      yield* watch.pipe(
        Stream.filter((state) => !state.running),
        Stream.runHead,
      );
      assert.equal((yield* read).messages.at(-1)?.text, "previous session");
      const page = (before: string, all = false) => service.readHistory({ threadId, before, all });
      const earlier = yield* page(latest.before);
      assert.isNotNull(earlier.before);
      const first = yield* page(earlier.before);
      assert.isNull(first.before);
      const all = yield* page(latest.before, true);
      assert.deepStrictEqual(all.messages, [...first.messages, ...earlier.messages]);
      assert.deepStrictEqual(
        [...all.messages, ...latest.messages].map((m) => m.id),
        rows.map((row) => row.id),
      );
      const other = yield* service.readHistory({
        threadId: ThreadId.make(randomUUID()),
        before: latest.before,
        all: true,
      });
      assert.deepStrictEqual(other.messages, []);
    }).pipe(Effect.provide(database)),
);

it.effect("a decision made outside the chat keeps the last turn's options and is the user's", () =>
  Effect.gen(function* () {
    yield* game;
    const seen: LiveTurn[] = [];
    const hub = yield* make({
      ...services,
      run: (turn) =>
        Effect.sync(() => {
          seen.push(turn);
          return "session";
        }),
    });
    const { id: threadId } = yield* hub.createThread({ projectId, title: "Assets" });
    const idle = snapshot(
      hub.watchThread({ threadId }).pipe(Stream.filter((state) => !state.running)),
    );
    yield* hub.sendMessage({ threadId, prompt: "build", model: "chosen", mode: "acceptEdits" });
    yield* idle;
    yield* hub.tell(threadId, "I accepted it.");
    yield* idle;
    assert.deepEqual(
      seen.map(({ prompt, model, mode, senderThreadId }) => ({
        prompt,
        model,
        mode,
        senderThreadId,
      })),
      [
        { prompt: "build", model: "chosen", mode: "acceptEdits", senderThreadId: undefined },
        {
          prompt: "I accepted it.",
          model: "chosen",
          mode: "acceptEdits",
          senderThreadId: undefined,
        },
      ],
    );
    yield* hub.pauseThread({ threadId });
    assert.include((yield* Effect.flip(hub.tell(threadId, "Again"))).message, "paused");
  }).pipe(Effect.provide(database)),
);
