import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { assert, it } from "@effect/vitest";
import { StudioMemoryThresholdGiB } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { expect, vi } from "vitest";
import { problem } from "../threads/Conversation.ts";
import { make } from "../threads/StudioHost.ts";
import { applyPreset } from "../resources/Workload.ts";
import { StudioError } from "./Companion.ts";

const launch = vi.hoisted(() => vi.fn());
const compiler = vi.hoisted(() => vi.fn());
const pending = vi.hoisted(() => vi.fn(async () => false));
const recover = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./Ownership.ts", () => ({ hasOwner: pending }));
vi.mock("./Studio.ts", async (original) => ({
  ...(await original<typeof import("./Studio.ts")>()),
  createStudio: launch,
  recoverStudio: recover,
  startCompiler: compiler,
}));
vi.mock("../mcp/Build.ts", () => ({ build: () => Effect.succeed({ isError: false }) }));
vi.mock("../toolchain/Toolchain.ts", () => ({ provision: () => Effect.succeed({ env: {} }) }));
vi.mock("../playtest/Scenario.ts", async (original) => ({
  ...(await original<typeof import("../playtest/Scenario.ts")>()),
  readScenario: async () => ({ players: 2, step: [] }),
}));
vi.mock("../playtest/Fingerprint.ts", async (original) => ({
  ...(await original<typeof import("../playtest/Fingerprint.ts")>()),
  fingerprint: async () => [],
}));
vi.mock("../playtest/Evidence.ts", () => ({
  reviewCommit: () => Effect.void,
  archive: (_home: string, _workspace: unknown, _start: unknown, result: unknown) =>
    Effect.succeed(result),
}));

const workspace = { threadId: randomUUID(), folder: "game" };
const session = () => ({
  ...workspace,
  studio: { pid: 123 },
  rojo: { port: 456 },
  companionVersion: "1",
  run: vi.fn(async (_code: string) => ({ output: "first" })),
  close: vi.fn(async () => {}),
  exited: vi.fn(() => false),
  unresponsive: vi.fn(() => false),
  inUse: vi.fn(async () => false),
});
const another = (folder: string) => ({
  ...session(),
  threadId: randomUUID(),
  folder,
  run: vi.fn(async (_code: string) => ({ output: folder })),
});
type Host = Effect.Success<ReturnType<typeof make>>;
const run = (host: Host, { threadId, folder }: typeof workspace) =>
  host.tools
    .find((tool) => tool.name === "studio_run")!
    .run({ threadId, folder }, { code: "return 1" })
    .pipe(Effect.map((result) => result.structuredContent));
const shown = (host: Host) => host.snapshot().sessions.map(({ phase }) => phase);
/** Advances the clock until the fiber ends, letting real promises settle in between. */
const settle = <A, E>(fiber: Fiber.Fiber<A, E>) =>
  Effect.gen(function* () {
    while (!fiber.pollUnsafe()) {
      yield* TestClock.adjust("1 second");
      yield* Effect.promise(() => setImmediate());
    }
    return yield* Fiber.join(fiber);
  });
const lowMemory = { available: () => 2 * 1024 ** 3, sample: async () => new Map() };

const multiplayerSession = () => ({
  ...session(),
  buildStamp: async () => "build",
  fingerprint: async () => ({ scripts: [] }),
  play: vi.fn(async () => {}),
  playResult: vi.fn(async () => ({
    status: "error",
    code: "studio-tool-failed",
    message: "Client disconnected.",
  })),
});

const profile = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "studio-memory-"))),
  (home) => Effect.promise(() => rm(home, { recursive: true, force: true })),
);

it("rejects nonpositive and nonfinite Studio memory thresholds", () => {
  for (const value of [0, -1, Infinity, NaN, "4.5"]) {
    expect(Schema.is(StudioMemoryThresholdGiB)(value)).toBe(false);
  }
});

it.effect("a saved memory limit applies immediately and survives a restart, even when off", () =>
  Effect.gen(function* () {
    const home = yield* profile;
    const options = { available: () => 5 * 1024 ** 3 };
    yield* Effect.scoped(
      Effect.gen(function* () {
        const host = yield* make(home, options);
        const state = host.watch.pipe(Stream.take(1), Stream.runCollect);
        expect((yield* state)[0]).toMatchObject({ memoryThresholdGiB: 4.5, lowMemory: false });
        yield* host.setMemoryThreshold(5.5);
        expect((yield* state)[0]?.lowMemory).toBe(true);
      }),
    );
    yield* Effect.scoped(
      Effect.gen(function* () {
        const host = yield* make(home, options);
        expect(host.snapshot()).toMatchObject({ memoryThresholdGiB: 5.5, lowMemory: true });
        yield* host.setMemoryThreshold(null);
      }),
    );
    const reopened = yield* make(home, options);
    expect(reopened.snapshot()).toMatchObject({ memoryThresholdGiB: null, lowMemory: false });
  }),
);

it.effect("agents take turns with Studio when memory is short", () =>
  Effect.gen(function* () {
    const host = yield* make("home", lowMemory);
    const [a, b] = [another("a"), another("b")];
    const reopened = { ...another("a"), threadId: a.threadId };
    launch
      .mockReset()
      .mockResolvedValueOnce(a)
      .mockResolvedValueOnce(b)
      .mockResolvedValueOnce(reopened);
    expect(yield* run(host, a)).toEqual({ output: "a" });
    const waiting = yield* Effect.forkScoped(run(host, b));
    yield* TestClock.adjust("50 seconds");
    expect(shown(host)).toEqual(["ready", "queued"]);
    expect(a.close).not.toHaveBeenCalled();
    yield* TestClock.adjust("15 seconds");
    expect(a.close).toHaveBeenCalledOnce();
    expect(yield* Fiber.join(waiting)).toEqual({ output: "b" });
    expect(shown(host)).toEqual(["ready"]);

    const back = yield* Effect.forkScoped(run(host, a));
    yield* TestClock.adjust("70 seconds");
    expect(b.close).toHaveBeenCalledOnce();
    expect(yield* Fiber.join(back)).toMatchObject({
      output: "a",
      note: expect.stringContaining("studio_run changes are gone"),
    });
    expect(yield* run(host, a)).toEqual({ output: "a" });
  }),
);

it.effect("Economy makes agents take turns with Studio whatever the free memory", () =>
  Effect.gen(function* () {
    yield* Effect.acquireRelease(applyPreset("economy"), () => applyPreset("automatic"));
    const host = yield* make("home", { ...lowMemory, available: () => 64 * 1024 ** 3 });
    const [a, b] = [another("a"), another("b")];
    launch.mockReset().mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    yield* run(host, a);
    const waiting = yield* Effect.forkScoped(run(host, b));
    yield* TestClock.adjust("50 seconds");
    expect(shown(host)).toEqual(["ready", "queued"]);
    yield* TestClock.adjust("15 seconds");
    expect(yield* Fiber.join(waiting)).toEqual({ output: "b" });
    expect(a.close).toHaveBeenCalledOnce();
  }),
);

it.effect("a waiting thread never closes a Studio that the user opened or uses", () =>
  Effect.gen(function* () {
    const host = yield* make("home", lowMemory);
    const [opened, used, playing, next] = ["opened", "used", "playing", "next"].map(another);
    assert(opened && used && playing && next);
    used.inUse.mockResolvedValue(true);
    playing.inUse.mockRejectedValue(new StudioError({ message: "Studio is not in edit mode" }));
    launch
      .mockReset()
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce(used)
      .mockResolvedValueOnce(playing)
      .mockResolvedValueOnce(next);
    yield* host.open(opened);
    for (const studio of [used, playing, next]) {
      const waiting = yield* Effect.forkScoped(run(host, studio));
      expect(yield* settle(waiting)).toEqual({ output: studio.folder });
    }
    expect(shown(host)).toEqual(["ready", "ready", "ready", "ready"]);
    expect(opened.close).not.toHaveBeenCalled();
  }),
);

it.effect("a long wait takes a busy thread's Studio only between two of its calls", () =>
  Effect.gen(function* () {
    const host = yield* make("home", lowMemory);
    const [a, b] = [another("a"), another("b")];
    launch.mockReset().mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    yield* run(host, a);
    const waiting = yield* Effect.forkScoped(run(host, b));
    for (let i = 0; i < 9; i++) {
      yield* TestClock.adjust("30 seconds");
      yield* run(host, a);
    }
    const finish = Promise.withResolvers<{ output: string }>();
    a.run.mockReturnValueOnce(finish.promise);
    const working = yield* Effect.forkScoped(run(host, a));
    yield* TestClock.adjust("2 minutes");
    expect(a.close).not.toHaveBeenCalled();
    finish.resolve({ output: "done" });
    expect(yield* Fiber.join(working)).toEqual({ output: "done" });
    yield* TestClock.adjust("4 seconds");
    expect(yield* Fiber.join(waiting)).toEqual({ output: "b" });
    expect(a.close).toHaveBeenCalledOnce();
  }),
);

it.effect("a stopped call leaves the queue, and the user can open a waiting thread's Studio", () =>
  Effect.gen(function* () {
    const host = yield* make("home", lowMemory);
    const [a, b, c] = [another("a"), another("b"), another("c")];
    launch.mockReset().mockResolvedValueOnce(a).mockResolvedValueOnce(c);
    yield* run(host, a);
    const stopped = yield* Effect.forkScoped(run(host, b));
    const waiting = yield* Effect.forkScoped(run(host, c));
    yield* TestClock.adjust("4 seconds");
    expect(shown(host)).toEqual(["ready", "queued", "queued"]);
    yield* Fiber.interrupt(stopped);
    expect(shown(host)).toEqual(["ready", "queued"]);
    yield* host.open(c);
    yield* TestClock.adjust("2 seconds");
    expect(yield* Fiber.join(waiting)).toEqual({ output: "c" });
    expect(a.close).not.toHaveBeenCalled();
    expect(launch).toHaveBeenCalledTimes(2);
  }),
);

it.effect("two-player rounds and new Studios wait until the current round ends", () =>
  Effect.gen(function* () {
    const host = yield* make("home", {
      available: () => 9 * 1024 ** 3,
      sample: async () => new Map(),
    });
    const first = multiplayerSession();
    const second = { ...multiplayerSession(), threadId: randomUUID(), folder: "second" };
    const third = another("third");
    launch
      .mockReset()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(third);
    yield* host.acquire(workspace);
    yield* host.acquire(second);
    const polling = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    first.playResult.mockImplementationOnce(async () => {
      polling.resolve();
      await finish.promise;
      return { status: "error", code: "studio-tool-failed", message: "Client disconnected." };
    });
    const tool = host.tools.find((t) => t.name === "playtest")!;
    const active = yield* Effect.forkScoped(tool.run(workspace, { scenario: "duo" }));
    yield* Effect.promise(() => polling.promise);
    const round = yield* Effect.forkScoped(tool.run(second, { scenario: "duo" }));
    const opening = yield* Effect.forkScoped(run(host, third));
    yield* TestClock.adjust("10 seconds");
    expect(second.play).not.toHaveBeenCalled();
    expect(shown(host)).toEqual(["ready", "ready", "queued"]);
    assert.match((yield* Effect.flip(host.open(third))).reason, /multiplayer/);
    finish.resolve();
    expect((yield* Fiber.join(active)).structuredContent).toMatchObject({
      reasons: [{ code: "studio-tool-failed", message: "Client disconnected." }],
    });
    yield* TestClock.adjust("4 seconds");
    yield* Fiber.join(round);
    expect(second.play).toHaveBeenCalledOnce();
    yield* TestClock.adjust("4 seconds");
    expect(yield* Fiber.join(opening)).toEqual({ output: "third" });
  }),
);

it.effect("two threads that both wait for a two-player round do not block each other", () =>
  Effect.gen(function* () {
    let free = 9 * 1024 ** 3;
    const host = yield* make("home", { available: () => free, sample: async () => new Map() });
    const first = multiplayerSession();
    const second = { ...multiplayerSession(), threadId: randomUUID(), folder: "second" };
    launch.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    yield* host.acquire(workspace);
    yield* host.acquire(second);
    free = 2 * 1024 ** 3;
    const tool = host.tools.find((t) => t.name === "playtest")!;
    const rounds = yield* Effect.forkScoped(
      Effect.all(
        [tool.run(workspace, { scenario: "duo" }), tool.run(second, { scenario: "duo" })],
        { concurrency: "unbounded" },
      ),
    );
    yield* settle(rounds);
    expect(first.play).toHaveBeenCalledOnce();
    expect(second.play).toHaveBeenCalledOnce();
    expect(second.close).not.toHaveBeenCalled();
  }),
);

it.effect(
  "a frozen Studio notifies its thread during another launch and stays owned until closed",
  () =>
    Effect.gen(function* () {
      const host = yield* make("home", {
        available: () => 9 * 1024 ** 3,
        sample: async () => new Map(),
      });
      const first = session();
      const other = { ...session(), threadId: randomUUID(), folder: "other" };
      const opening = Promise.withResolvers<typeof other>();
      const started = Promise.withResolvers<void>();
      launch
        .mockReset()
        .mockResolvedValueOnce(first)
        .mockImplementationOnce(() => {
          started.resolve();
          return opening.promise;
        })
        .mockResolvedValueOnce(session());
      yield* host.acquire(workspace);
      yield* Effect.forkScoped(host.acquire(other));
      yield* Effect.promise(() => started.promise);
      const phases = Stream.runCollect(host.watch.pipe(Stream.take(1))).pipe(
        Effect.map(([status]) => status?.sessions.map((s) => s.phase)),
      );
      yield* TestClock.adjust("16 seconds");
      first.unresponsive.mockReturnValue(true);
      yield* TestClock.adjust("2 seconds");
      const during = yield* phases;
      opening.resolve(other);
      assert.deepEqual(during, ["unresponsive", "starting"]);
      assert.isUndefined(host.connected(workspace.threadId, workspace.folder));
      const tool = host.tools.find((t) => t.name === "studio_run")!;
      const result = yield* tool.run(workspace, { code: "return 1" });
      assert.isTrue(result.isError);
      const { message } = result.structuredContent;
      assert(typeof message === "string");
      assert.match(message, /not responding/);
      assert.equal(first.run.mock.calls.length, 0);
      assert.equal(first.close.mock.calls.length, 0);
      first.unresponsive.mockReturnValue(false);
      yield* TestClock.adjust("2 seconds");
      assert.deepEqual(yield* phases, ["ready", "ready"]);
      first.unresponsive.mockReturnValue(true);
      yield* TestClock.adjust("2 seconds");
      yield* host.close(workspace.threadId);
      assert.equal(first.close.mock.calls.length, 1);
      assert.equal(other.close.mock.calls.length, 0);
      assert.notStrictEqual((yield* host.acquire(workspace)).close, first.close);
      assert.deepEqual(yield* phases, ["ready", "ready"]);
    }),
);

it.effect("paused threads cannot launch, use an existing Studio or start a compiler", () =>
  Effect.gen(function* () {
    let paused = true;
    const host = yield* make("home", {
      available: () => 9 * 1024 ** 3,
      sample: async () => new Map(),
      canLaunch: (id) =>
        paused && id === workspace.threadId ? Effect.fail(problem("Paused")) : Effect.void,
    });
    launch.mockReset().mockResolvedValueOnce(session());
    compiler.mockReset();
    assert.equal((yield* Effect.flip(host.open(workspace))).reason, "Paused");
    assert.equal((yield* Effect.flip(host.startCompiler(workspace))).reason, "Paused");
    assert.equal(compiler.mock.calls.length, 0);
    assert.equal(launch.mock.calls.length, 0);
    paused = false;
    yield* host.acquire(workspace);
    paused = true;
    assert.equal((yield* Effect.flip(host.acquire(workspace))).reason, "Paused");
    yield* host.close(workspace.threadId);
    assert.equal(launch.mock.calls.length, 1);
  }),
);

it.effect(
  "only the owner's Studio attaches to a live compiler and closing it preserves compilation",
  () =>
    Effect.gen(function* () {
      const host = yield* make("home", {
        available: () => 9 * 1024 ** 3,
        sample: async () => new Map(),
      });
      const handle = {
        sessionId: randomUUID(),
        running: async () => true,
        close: vi.fn(async () => {}),
      };
      const other = { threadId: randomUUID(), folder: "other" };
      const first = session();
      compiler.mockResolvedValueOnce(handle);
      launch
        .mockReset()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce({ ...session(), ...other });
      assert.equal((yield* host.startCompiler(workspace)).sessionId, handle.sessionId);
      yield* host.acquire(workspace);
      yield* host.acquire(other);
      assert.strictEqual(launch.mock.calls[0]?.[1], handle);
      assert.isUndefined(launch.mock.calls[1]?.[1]);
      assert.match(
        (yield* Effect.flip(host.stopCompiler(workspace.threadId))).reason,
        /Close Studio/,
      );
      yield* host.close(workspace.threadId);
      assert.equal(first.close.mock.calls.length, 1);
      assert.equal(handle.close.mock.calls.length, 0);
      assert.isTrue(yield* host.stopCompiler(workspace.threadId));
      assert.isFalse(yield* host.stopCompiler(workspace.threadId));
      assert.equal(handle.close.mock.calls.length, 1);
    }),
);

it.effect("close failure keeps ownership until a successful retry before relaunch", () =>
  Effect.gen(function* () {
    launch.mockReset();
    const host = yield* make("home", {
      available: () => 9 * 1024 ** 3,
      sample: async () => new Map(),
    });
    const first = session();
    first.close.mockRejectedValueOnce(new Error("down failed"));
    launch.mockResolvedValueOnce(first).mockResolvedValueOnce(session());
    yield* host.acquire(workspace);
    assert.equal((yield* Effect.flip(host.close(workspace.threadId))).reason, "down failed");
    assert.equal(
      (yield* Stream.runCollect(host.watch.pipe(Stream.take(1))))[0]?.sessions[0]?.phase,
      "unresponsive",
    );
    assert.isUndefined(host.connected(workspace.threadId, workspace.folder));
    yield* Effect.flip(host.acquire(workspace));
    yield* host.release(workspace.threadId);
    assert.equal(first.close.mock.calls.length, 2);
    assert.deepEqual((yield* Stream.runCollect(host.watch.pipe(Stream.take(1))))[0]?.sessions, []);
    assert.notStrictEqual((yield* host.acquire(workspace)).close, first.close);
  }),
);

it.effect("the host retires only an exited Studio and stops probing it", () =>
  Effect.gen(function* () {
    launch.mockReset();
    const host = yield* make("home", {
      available: () => 9 * 1024 ** 3,
      sample: async () => new Map(),
    });
    const first = session();
    launch.mockResolvedValueOnce(first);
    yield* host.acquire(workspace);
    yield* TestClock.adjust("4 seconds");
    assert.equal(first.close.mock.calls.length, 0);
    first.exited.mockReturnValue(true);
    yield* TestClock.adjust("4 seconds");
    assert.deepEqual((yield* Stream.runCollect(host.watch.pipe(Stream.take(1))))[0]?.sessions, []);
    assert.equal(first.close.mock.calls.length, 1);
    first.exited.mockClear();
    yield* TestClock.adjust("4 seconds");
    assert.equal(first.exited.mock.calls.length, 0);
    const next = session();
    launch.mockResolvedValueOnce(next);
    yield* host.acquire(workspace);
    next.exited.mockReturnValue(true);
    yield* TestClock.adjust("2 seconds");
    assert.equal(next.close.mock.calls.length, 1);
  }),
);

it.effect("startup recovers a recorded session before the next Studio opens", () =>
  Effect.gen(function* () {
    pending.mockResolvedValueOnce(true);
    const host = yield* make("home", {
      available: () => 9 * 1024 ** 3,
      sample: async () => new Map(),
    });
    yield* host.close(undefined);
    assert.equal(recover.mock.calls.length, 1);
  }),
);

it.effect("two worktrees keep independent sessions", () =>
  Effect.gen(function* () {
    const host = yield* make("home", {
      available: () => 9 * 1024 ** 3,
      sample: async () =>
        new Map([
          [123, 2000],
          [124, 3000],
        ]),
    });
    const a = session(),
      b = {
        ...session(),
        threadId: randomUUID(),
        folder: "other",
        studio: { pid: 124 },
        run: vi.fn(async (_code: string) => ({ output: "second" })),
      };
    launch.mockReset().mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    yield* host.acquire(workspace);
    yield* host.acquire(b);
    const tool = host.tools.find((t) => t.name === "studio_run")!;
    const responses = yield* Effect.all(
      [tool.run(workspace, { code: "return 1" }), tool.run(b, { code: "return 2" })],
      { concurrency: "unbounded" },
    );
    assert.deepEqual(
      responses.map((r) => r.structuredContent.output),
      ["first", "second"],
    );
    assert.deepEqual(a.run.mock.calls, [["return 1"]]);
    assert.deepEqual(b.run.mock.calls, [["return 2"]]);
    yield* TestClock.adjust("9 seconds");
    const [status] = yield* Stream.runCollect(host.watch.pipe(Stream.take(1)));
    assert.deepEqual(
      status?.sessions.map((s) => s.memoryBytes),
      [2000, 3000],
    );
    assert.strictEqual((yield* host.acquire(workspace)).close, a.close);
    yield* host.close(b.threadId);
    assert.equal(b.close.mock.calls.length, 1);
    assert.equal(a.close.mock.calls.length, 0);
    launch.mockResolvedValueOnce(b);
    yield* host.acquire(b);
    assert.equal(launch.mock.calls.length, 3);
    assert.strictEqual((yield* host.acquire(workspace)).close, a.close);
    assert.match(
      (yield* Effect.flip(host.acquire({ ...workspace, folder: "other" }))).reason,
      /worktree changed/,
    );
  }),
);
