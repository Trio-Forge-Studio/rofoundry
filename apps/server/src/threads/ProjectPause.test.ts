import { resolve } from "node:path";
import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadError, type ThreadId } from "@rofoundry/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Database from "../persistence/Database.ts";
import { projects } from "../persistence/schema.ts";
import { launchGuard, make, type Services } from "./Threads.ts";

const database = Database.layer({
  filename: ":memory:",
  migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
});
const projectId = ProjectId.make("game");
const ref = { projectId };
const seed = Effect.gen(function* () {
  const db = yield* Database.Database;
  for (const id of ["game", "other"])
    yield* db.insert(projects).values({ id, name: id, folder: id, createdAt: "0" });
});

type Turn = Parameters<Services["run"]>[0];
type Hub = Effect.Success<ReturnType<typeof make>>;

/** Agents that work until they are stopped, or until the test finishes their turn. */
const agents = Effect.gen(function* () {
  const turns = yield* Queue.unbounded<Turn & { finish: Effect.Effect<unknown> }>();
  const services: Services = {
    create: (_, id, title) => Effect.succeed({ folder: id, branch: title, baseCommit: "base" }),
    prepare: () => Effect.void,
    rename: (_, _thread, title, save) => save(title),
    verify: () => Effect.void,
    discard: () => Effect.void,
    generateTitle: () => Effect.succeed("Title"),
    images: { save: () => Effect.die("Unexpected"), url: () => Effect.die("Unexpected") },
    run: (input) =>
      Effect.gen(function* () {
        const session = input.sessionId ?? "session-" + input.thread.id;
        input.onSession?.(session);
        const done = yield* Deferred.make<void>();
        yield* Queue.offer(turns, { ...input, finish: Deferred.succeed(done, undefined) });
        yield* Deferred.await(done);
        input.emit({ kind: "assistant", text: "Done." });
        return session;
      }),
  };
  return { services, next: Queue.take(turns), idle: Queue.size(turns) };
});
const settled = (hub: Hub, threadId: ThreadId) =>
  hub.watchThread({ threadId }).pipe(
    Stream.filter((state) => !state.running),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
  );
const start = (hub: Hub, prompt: string, project = projectId) =>
  hub.startThread({ projectId: project, provider: "claude", prompt, mode: "acceptEdits" });

it.effect("pausing a project stops its agents, and resuming continues each one", () =>
  Effect.gen(function* () {
    yield* seed;
    const { services, next, idle } = yield* agents;
    const released: string[] = [];
    const hub = yield* make(services, undefined, undefined, (id) =>
      Effect.sync(() => released.push(id)),
    );
    const canLaunch = yield* launchGuard;
    const first = yield* start(hub, "Build the shop");
    yield* next;
    const second = yield* start(hub, "Fix the map");
    const asking = yield* next;
    // A pause is no answer to a pending approval.
    const approval = asking.ask({ tool: "Bash", description: "bun test" });
    const elsewhere = yield* start(hub, "Another game", ProjectId.make("other"));
    const untouched = yield* next;
    const stopped = yield* hub.createThread({ projectId, title: "Paused by the user" });
    yield* hub.pauseThread({ threadId: stopped.id });
    released.length = 0;

    yield* hub.pauseProject(ref);
    assert.isFalse(yield* Effect.promise(() => approval));
    assert.sameMembers(released, [first.id, second.id, stopped.id]);
    assert.isTrue((yield* hub.listThreads(ref)).every(({ paused }) => paused));
    for (const refused of [
      canLaunch(first.id),
      hub.sendMessage({ threadId: first.id, prompt: "More" }),
      hub.agents.sendFromThread(projectId, second.id, first.id, "More"),
      start(hub, "One more"),
      hub.createThread({ projectId, title: "Empty" }),
    ])
      assert.include((yield* Effect.flip(refused)).message, "paused");
    yield* canLaunch(elsewhere.id);
    assert.strictEqual(yield* idle, 0);

    yield* hub.resumeProject(ref);
    const continued = [yield* next, yield* next];
    assert.sameMembers(
      continued.map(({ sessionId }) => sessionId),
      ["session-" + first.id, "session-" + second.id],
    );
    for (const turn of continued) {
      assert.isTrue(turn.restart);
      assert.strictEqual(turn.mode, "acceptEdits");
      yield* turn.finish;
      assert.strictEqual((yield* settled(hub, turn.thread.id)).messages.at(-1)?.text, "Done.");
    }
    yield* canLaunch(first.id);
    assert.include((yield* Effect.flip(canLaunch(stopped.id))).message, "paused");
    yield* untouched.finish;
    assert.strictEqual(yield* idle, 0);
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.effect("a paused project stays paused after a restart and continues when resumed", () =>
  Effect.gen(function* () {
    yield* seed;
    const { services, next, idle } = yield* agents;
    const thread = yield* Effect.gen(function* () {
      const hub = yield* make(services);
      const started = yield* start(hub, "Build the shop");
      yield* next;
      yield* hub.pauseProject(ref);
      return started;
    }).pipe(Effect.scoped);

    const hub = yield* make(services);
    // The user turned off "Continue threads after restart", which is about restarts only.
    yield* hub.syncRestarts(false);
    assert.strictEqual(yield* idle, 0);
    assert.isTrue((yield* hub.listThreads(ref))[0]?.paused);
    yield* hub.resumeProject(ref);
    const turn = yield* next;
    assert.strictEqual(turn.sessionId, "session-" + thread.id);
    yield* turn.finish;
    yield* settled(hub, thread.id);
    yield* hub.pauseProject(ref);
    yield* hub.resumeProject(ref);
    assert.strictEqual(yield* idle, 0);
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.effect("queued messages and a waiting parent go on after the resume", () =>
  Effect.gen(function* () {
    yield* seed;
    const { services, next } = yield* agents;
    const hub = yield* make(services);
    const parent = yield* start(hub, "Plan the update");
    const planning = yield* next;
    const child = yield* hub.agents.launch(
      { projectId, provider: "claude", prompt: "Draw the icons" },
      { senderThreadId: parent.id, parentThreadId: parent.id },
    );
    yield* next;
    yield* planning.finish;
    yield* settled(hub, parent.id);
    const other = yield* start(hub, "Fix the map");
    yield* next;
    yield* hub.sendMessage({ threadId: other.id, prompt: "Then test it", followUp: "queue" });

    yield* hub.pauseProject(ref);
    yield* hub.resumeProject(ref);
    const continued = [yield* next, yield* next];
    for (const turn of continued) {
      yield* turn.finish;
      const following = yield* next;
      if (turn.thread.id === child.id) {
        assert.strictEqual(following.thread.id, parent.id);
        assert.include(following.prompt, `Delegated task ${child.id} [completed]`);
      } else {
        assert.strictEqual(following.thread.id, other.id);
        assert.strictEqual(following.prompt, "Then test it");
      }
      yield* following.finish;
    }
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.effect("a Studio that does not close is reported, and the other threads still stop", () =>
  Effect.gen(function* () {
    yield* seed;
    const { services, next } = yield* agents;
    let stuck: string | undefined;
    const hub = yield* make(services, undefined, undefined, (id) =>
      id === stuck ? Effect.fail(new ThreadError({ reason: "Studio did not close" })) : Effect.void,
    );
    const first = yield* start(hub, "One");
    const second = yield* start(hub, "Two");
    yield* next;
    yield* next;
    stuck = first.id;
    const error = yield* Effect.flip(hub.pauseProject(ref));
    assert.strictEqual(error.message, "Studio did not close");
    for (const { id } of [first, second]) assert.isFalse((yield* settled(hub, id)).running);
    stuck = undefined;
    yield* hub.pauseProject(ref);
    yield* hub.resumeProject(ref);
    assert.sameMembers([(yield* next).thread.id, (yield* next).thread.id], [first.id, second.id]);
  }).pipe(Effect.scoped, Effect.provide(database)),
);

it.effect("deleting a project stops its agents first and lets nothing start meanwhile", () =>
  Effect.gen(function* () {
    yield* seed;
    const { services, next, idle } = yield* agents;
    const creating = yield* Deferred.make<void>();
    const finishCreation = yield* Deferred.make<void>();
    const discarded: string[] = [];
    const released: string[] = [];
    const hub = yield* make(
      {
        ...services,
        create: (project, id, title) =>
          title === "Slow"
            ? Deferred.succeed(creating, undefined).pipe(
                Effect.andThen(Deferred.await(finishCreation)),
                Effect.andThen(services.create(project, id, title)),
              )
            : services.create(project, id, title),
        discard: (_, id) => Effect.sync(() => discarded.push(id)),
      },
      undefined,
      undefined,
      (id) => Effect.sync(() => released.push(id)),
    );
    const running = yield* start(hub, "Build the shop");
    yield* next;
    const elsewhere = yield* start(hub, "Another game", ProjectId.make("other"));
    const untouched = yield* next;
    const slow = yield* Effect.forkChild(hub.createThread({ projectId, title: "Slow" }));
    yield* Deferred.await(creating);

    let erased: ReadonlyArray<ThreadId> | undefined;
    let late: Fiber.Fiber<string> | undefined;
    const deletion = yield* Effect.forkChild(
      hub.deleteProject(projectId, (_, ids) =>
        Effect.gen(function* () {
          erased = ids;
          assert.include(released, running.id);
          late = yield* start(hub, "Too late").pipe(
            Effect.flip,
            Effect.map(({ message }) => message),
            Effect.orDie,
            Effect.forkDetach,
          );
          yield* Effect.yieldNow;
          return yield* new ThreadError({ reason: "A file is in use" });
        }),
      ),
    );
    while (!released.includes(running.id)) yield* Effect.yieldNow;
    assert.isUndefined(erased);
    yield* Deferred.succeed(finishCreation, undefined);
    const created = yield* Effect.exit(Fiber.join(slow));

    assert.strictEqual((yield* Effect.flip(Fiber.join(deletion))).message, "A file is in use");
    assert.isOk(late);
    assert.include(yield* Fiber.join(late), "paused");
    // The thread that was being created is either erased with the others or never saved.
    assert.sameMembers(
      [...(erased ?? [])],
      [running.id, ...(Exit.isSuccess(created) ? [created.value.id] : [])],
    );
    assert.lengthOf(discarded, Exit.isSuccess(created) ? 0 : 1);
    // A failed deletion leaves the project listed and paused.
    assert.isTrue((yield* hub.listThreads(ref)).every(({ paused }) => paused));
    assert.isFalse((yield* hub.listThreads({ projectId: elsewhere.projectId }))[0]?.paused);
    yield* untouched.finish;
    assert.strictEqual(yield* idle, 0);
  }).pipe(Effect.scoped, Effect.provide(database)),
);
