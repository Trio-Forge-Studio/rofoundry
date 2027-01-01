import { inLinuxEngine } from "../wsl/Channel.ts";
import * as Linux from "../wsl/LinuxStudio.ts";
import { freemem } from "node:os";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  defaultStudioMemoryThresholdGiB,
  StudioMemoryThresholdGiB,
  type StudioState,
  type StudioSession,
  type ThreadError,
  ThreadId,
} from "@rofoundry/contracts";
import { log } from "@rofoundry/contracts/diagnostics";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import * as Latch from "effect/Latch";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { auditTool } from "../audits/Audit.ts";
import { build } from "../mcp/Build.ts";
import { native } from "../resources/Native.ts";
import { oneStudio } from "../resources/Workload.ts";
import type { Tool, Workspace } from "../mcp/Gateway.ts";
import { playtestTool } from "../playtest/Playtest.ts";
import { timeoutMessage, unresponsiveMessage } from "../studio/Companion.ts";
import { hasOwner } from "../studio/Ownership.ts";
import { bundledPlugin } from "../studio/Plugin.ts";
import { syncArt } from "../art/Store.ts";
import { createStudio, recoverStudio, startCompiler as createCompiler } from "../studio/Studio.ts";
import { provision } from "../toolchain/Toolchain.ts";
import { problem } from "./Conversation.ts";

type Session = Awaited<ReturnType<typeof createStudio>>;
const failure = (error: unknown) =>
  problem(error instanceof Error ? error.message : "Studio did not respond.");
const io = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: failure });

const gib = 1024 ** 3;
/** A Studio without a tool call for this long gives way to a waiting thread. */
const idleMs = 60_000;
/** A thread that has waited this long takes the next Studio that is between two calls. */
const patienceMs = 5 * 60_000;
interface Ticket {
  readonly threadId: string;
  readonly since: number;
  /** Set once the thread was told to wait. */
  waited: boolean;
}
const execute = promisify(execFile);
export async function workingSets(pids: number[]) {
  const result = new Map<number, number>();
  if (!pids.length || process.platform !== "win32") return result;
  const api = await native;
  if (api) return api.workingSets(pids);
  const { stdout } = await execute(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-Process -Id " +
        pids.join(",") +
        " -ErrorAction SilentlyContinue | ForEach-Object { Write-Output ( [string]$_.Id + ',' + [string]$_.WorkingSet64 ) }",
    ],
    { windowsHide: true, timeout: 4000 },
  );
  for (const line of stdout.trim().split(/\r?\n/)) {
    const [pid, bytes] = line.split(",").map(Number);
    if (pid && bytes) result.set(pid, bytes);
  }
  return result;
}

export const make = Effect.fn("StudioHost.make")(function* (
  dataDirectory: string,
  options: {
    available?: typeof freemem;
    sample?: typeof workingSets;
    canLaunch?: (threadId: string) => Effect.Effect<void, ThreadError>;
    pluginSource?: string;
    desktop?: "user" | "hidden";
  } = {},
) {
  if (inLinuxEngine) yield* io(Linux.sample).pipe(Effect.orDie);
  const available = options.available ?? (inLinuxEngine ? Linux.available : freemem);
  const sample = options.sample ?? workingSets;
  const guard = yield* Semaphore.make(1);
  const thresholdFile = join(dataDirectory, "studio-memory-gib");
  let memoryThresholdGiB = yield* io(() => readFile(thresholdFile, "utf8")).pipe(
    Effect.map((saved) => (saved === "off" ? null : Number(saved))),
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.NullOr(StudioMemoryThresholdGiB))),
    Effect.orElseSucceed(() => defaultStudioMemoryThresholdGiB),
  );
  let multiplayer: Session | undefined;
  const active = yield* Latch.make();
  const live = new Map<string, { session: Session; folder: string; openedByUser: boolean }>();
  const queue: Ticket[] = [];
  const uses = new Map<string, { calls: number; at: number }>();
  /** Threads that lost an idle Studio to the queue and have not reopened one yet. */
  const reclaimed = new Set<string>();
  const retiring = new WeakSet<Session>();
  const unavailable = (session: Session) => retiring.has(session) || session.unresponsive();
  const ready = (session: Session) =>
    unavailable(session) ? Effect.fail(problem(unresponsiveMessage)) : Effect.succeed(session);
  const compilers = new Map<string, Awaited<ReturnType<typeof createCompiler>>>();
  const sessions = new Map<string, StudioSession>();
  const short = (availableBytes: number) =>
    memoryThresholdGiB !== null && availableBytes < memoryThresholdGiB * gib;
  function snapshot(): StudioState {
    const availableBytes = available();
    return {
      sessions: [...sessions.values()],
      availableBytes,
      memoryThresholdGiB,
      lowMemory: short(availableBytes),
    };
  }
  const state = yield* SubscriptionRef.make(snapshot());
  const publish = () => SubscriptionRef.set(state, snapshot());
  const setMemoryThreshold = Effect.fn("StudioHost.setMemoryThreshold")(
    function* (value: number | null) {
      yield* io(async () => {
        await writeFile(thresholdFile + ".tmp", value === null ? "off" : String(value));
        await rename(thresholdFile + ".tmp", thresholdFile);
      });
      memoryThresholdGiB = value;
      yield* publish();
    },
    Effect.uninterruptible,
    guard.withPermits(1),
  );
  const recover = Effect.gen(function* () {
    if (!(yield* io(() => hasOwner(dataDirectory)))) return;
    const { env } = yield* provision(dataDirectory).pipe(Effect.mapError(failure));
    yield* io(() =>
      recoverStudio(dataDirectory, env, new Set([...live.keys(), ...compilers.keys()])),
    );
  });
  const report = Effect.catch(() => log("studio.maintenanceFailed"));
  yield* recover.pipe(
    Effect.uninterruptible,
    guard.withPermits(1),
    report,
    Effect.forkScoped({ startImmediately: true }),
  );
  const retire = Effect.fnUntraced(function* (session: Session) {
    retiring.add(session);
    yield* io(session.close).pipe(
      Effect.tapError(() => {
        const entry = sessions.get(session.threadId);
        if (entry) sessions.set(session.threadId, { ...entry, phase: "unresponsive" });
        return publish();
      }),
    );
    live.delete(session.threadId);
    sessions.delete(session.threadId);
    if (!live.size) yield* active.close;
    yield* publish();
  });
  const inspect = Effect.gen(function* () {
    for (const { session } of live.values())
      if (session.exited()) yield* retire(session).pipe(report);
  });
  /**
   * Whether the first thread in the queue can use more memory now. When memory is short, or when
   * the resource preset allows agents a single Studio, each call closes at most one idle Studio, so the next call sees what that freed. Once no other agent works
   * in a Studio, waiting frees nothing more and the thread goes ahead.
   */
  const admit = Effect.fnUntraced(function* (ticket: Ticket) {
    if (multiplayer || queue[0] !== ticket) return false;
    if (inLinuxEngine) yield* io(Linux.sample);
    if (!short(available()) && !oneStudio()) return true;
    const now = yield* Clock.currentTimeMillis;
    const idle = now - ticket.since < patienceMs ? idleMs : 0;
    const lastUse = (id: string) => uses.get(id) ?? { calls: 0, at: 0 };
    const others = Array.from(live.values())
      .filter(
        ({ session, openedByUser }) =>
          !openedByUser &&
          !unavailable(session) &&
          !queue.some(({ threadId, waited }) => waited && threadId === session.threadId),
      )
      .toSorted((a, b) => lastUse(a.session.threadId).at - lastUse(b.session.threadId).at);
    let busy = false;
    for (const { session } of others) {
      const working = () => lastUse(session.threadId).calls > 0;
      if (working() || now - lastUse(session.threadId).at < idle) {
        busy = true;
        continue;
      }
      if (yield* io(session.inUse).pipe(Effect.orElseSucceed(() => true))) continue;
      if (!working()) {
        yield* retire(session).pipe(
          Effect.tap(() => Effect.sync(() => reclaimed.add(session.threadId))),
          report,
        );
      }
      return false;
    }
    return !busy;
  });
  /** Repeats `attempt` until it returns a value. The thread keeps its place in the queue meanwhile. */
  const queued = <A>(
    threadId: string,
    attempt: (ticket: Ticket) => Effect.Effect<A | undefined, ThreadError>,
  ) =>
    Effect.acquireUseRelease(
      Effect.map(Clock.currentTimeMillis, (since) => {
        const ticket: Ticket = { threadId, since, waited: false };
        queue.push(ticket);
        return ticket;
      }),
      (ticket) =>
        Effect.gen(function* () {
          while (true) {
            const result = yield* attempt(ticket);
            if (result !== undefined) return result;
            ticket.waited = true;
            yield* Effect.interruptible(Effect.sleep("2 seconds"));
          }
        }),
      (ticket) =>
        Effect.suspend(() => {
          queue.splice(queue.indexOf(ticket), 1);
          if (
            sessions.get(threadId)?.phase !== "queued" ||
            queue.some((other) => other.threadId === threadId)
          )
            return Effect.void;
          sessions.delete(threadId);
          return publish();
        }),
    );
  const authorizeMultiplayer = (session: Session) =>
    queued(session.threadId, (ticket) =>
      Effect.gen(function* () {
        if (options.canLaunch) yield* options.canLaunch(session.threadId);
        if (
          live.get(session.threadId)?.session !== session ||
          session.exited() ||
          unavailable(session)
        )
          return yield* problem("The multiplayer Studio is no longer available.");
        if (!(yield* admit(ticket))) return undefined;
        multiplayer = session;
        return yield* Effect.succeed(
          Effect.sync(() => {
            if (multiplayer === session) multiplayer = undefined;
          }),
        );
      }).pipe(Effect.uninterruptible, guard.withPermits(1)),
    ).pipe(Effect.withSpan("StudioHost.multiplayer"));
  const studioOptions = (workspace: Workspace, env: NodeJS.ProcessEnv) => ({
    dataDirectory,
    env,
    threadId: ThreadId.make(workspace.threadId),
    worktree: workspace.folder,
    pluginSource: options.pluginSource ?? bundledPlugin(),
    desktop:
      options.desktop ??
      (process.env["ROFOUNDRY_STUDIO_HIDDEN"] === "1" ? ("hidden" as const) : ("user" as const)),
  });
  const startCompiler = Effect.fn("StudioHost.startCompiler")(
    function* (workspace: Workspace) {
      const { threadId } = workspace;
      if (options.canLaunch) yield* options.canLaunch(threadId);
      if (live.has(threadId) || compilers.has(threadId))
        return yield* problem("This thread already owns a Forge session.");
      const { env } = yield* provision(dataDirectory).pipe(Effect.mapError(failure));
      yield* syncArt(workspace.folder);
      const compiler = yield* io(() => createCompiler(studioOptions(workspace, env)));
      compilers.set(threadId, compiler);
      return { sessionId: compiler.sessionId, running: compiler.running };
    },
    Effect.uninterruptible,
    guard.withPermits(1),
  );
  const stopCompiler = Effect.fn("StudioHost.stopCompiler")(
    function* (threadId: string) {
      const compiler = compilers.get(threadId);
      if (!compiler) return false;
      if (live.has(threadId)) return yield* problem("Close Studio before stopping its compiler.");
      yield* io(compiler.close);
      return compilers.delete(threadId);
    },
    Effect.uninterruptible,
    guard.withPermits(1),
  );
  const start = Effect.fn("StudioHost.launch")(function* (
    { threadId: id, folder }: Workspace,
    prepared?: Effect.Success<ReturnType<typeof build>>,
  ) {
    const threadId = ThreadId.make(id);
    sessions.set(threadId, { threadId, phase: "starting" });
    yield* publish();
    return yield* Effect.gen(function* () {
      const compiled =
        prepared ?? (yield* build(dataDirectory, folder).pipe(Effect.mapError(failure)));
      if (compiled.isError) return yield* problem("Fix the build errors before opening Studio.");
      const { env } = yield* provision(dataDirectory).pipe(Effect.mapError(failure));
      const opening = studioOptions({ threadId, folder }, env);
      const session = yield* io(() =>
        inLinuxEngine ? Linux.linuxStudio(opening) : createStudio(opening, compilers.get(threadId)),
      );
      live.set(threadId, { session, folder, openedByUser: false });
      yield* active.open;
      sessions.set(threadId, {
        threadId,
        phase: "ready",
        pid: session.studio.pid,
        port: session.rojo.port,
        version: session.companionVersion,
      });
      yield* publish();
      return session;
    }).pipe(
      Effect.onError(() => {
        sessions.delete(threadId);
        return publish();
      }),
    );
  });
  /** Opens the thread's Studio, or returns nothing while its ticket has to wait. */
  const tryLaunch = (
    workspace: Workspace,
    ticket?: Ticket,
    prepared?: Effect.Success<ReturnType<typeof build>>,
  ) =>
    Effect.gen(function* () {
      const threadId = ThreadId.make(workspace.threadId);
      if (options.canLaunch) yield* options.canLaunch(threadId);
      yield* inspect;
      const existing = live.get(threadId);
      if (existing) {
        if (existing.folder !== workspace.folder)
          return yield* problem("This thread's worktree changed.");
        return yield* ready(existing.session);
      }
      if (multiplayer && !ticket)
        return yield* problem(
          "Wait for the multiplayer test to finish before opening another Studio.",
        );
      if (!ticket?.waited) yield* recover.pipe(report);
      if (ticket && !(yield* admit(ticket))) {
        if (sessions.get(threadId)?.phase !== "queued") {
          sessions.set(threadId, { threadId, phase: "queued" });
          yield* publish();
        }
        return undefined;
      }
      return yield* start(workspace, prepared);
    }).pipe(Effect.uninterruptible, guard.withPermits(1));
  const launch = (workspace: Workspace, prepared?: Effect.Success<ReturnType<typeof build>>) =>
    queued(workspace.threadId, (ticket) => tryLaunch(workspace, ticket, prepared));
  const acquire = (workspace: Workspace) =>
    Effect.suspend(() => {
      const existing = live.get(workspace.threadId);
      if (
        !existing ||
        existing.folder !== workspace.folder ||
        existing.session.exited() ||
        retiring.has(existing.session)
      )
        return launch(workspace);
      return Effect.gen(function* () {
        if (options.canLaunch) yield* options.canLaunch(workspace.threadId);
        if (live.get(workspace.threadId) !== existing)
          return yield* problem("This thread's Studio session changed.");
        return yield* ready(existing.session);
      });
    });
  /** Opens a Studio for the user. It skips the queue, and the queue never closes it. */
  const open = Effect.fnUntraced(function* (workspace: Workspace) {
    yield* tryLaunch(workspace);
    const entry = live.get(workspace.threadId);
    if (entry) entry.openedByUser = true;
  });
  const close = Effect.fn("StudioHost.close")(
    function* (threadId: string | undefined) {
      if (threadId !== undefined) {
        const entry = live.get(threadId);
        if (entry) yield* retire(entry.session);
        return;
      }
      for (const { session } of live.values()) yield* retire(session).pipe(report);
    },
    Effect.uninterruptible,
    guard.withPermits(1),
  );
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* close(undefined).pipe(report);
      for (const id of compilers.keys()) yield* stopCompiler(id).pipe(report);
    }),
  );
  yield* active.await.pipe(
    Effect.andThen(Effect.sleep("2 seconds")),
    Effect.andThen(
      Effect.gen(function* () {
        let changed = false;
        for (const [id, { session }] of live) {
          const entry = sessions.get(id);
          const phase = unavailable(session) ? "unresponsive" : "ready";
          if (!entry || entry.phase === phase) continue;
          sessions.set(id, { ...entry, phase });
          changed = true;
        }
        if (changed) yield* publish();
      }),
    ),
    Effect.forever,
    Effect.forkScoped,
  );
  yield* active.await.pipe(
    Effect.andThen(Effect.sleep("2 seconds")),
    Effect.andThen(inspect.pipe(Effect.uninterruptible, guard.withPermits(1), report)),
    Effect.forever,
    Effect.forkScoped,
  );
  yield* Effect.gen(function* () {
    const pids = Array.from(live.values(), (entry) => entry.session.studio.pid);
    const sizes = yield* io(async () => {
      if (!inLinuxEngine) return sample(pids);
      const hostState = await Linux.sample();
      const hostSizes = new Map<number, number>();
      for (const { session } of live.values()) {
        const entry = hostState.sessions.find((s) => s.session === session.sessionId);
        if (entry) hostSizes.set(session.studio.pid, entry.memory);
      }
      return hostSizes;
    }).pipe(Effect.orElseSucceed(() => new Map<number, number>()));
    for (const [id, entry] of sessions) {
      const memoryBytes = entry.pid && sizes.get(entry.pid);
      if (memoryBytes) sessions.set(id, { ...entry, memoryBytes });
    }
    yield* publish();
  }).pipe(Effect.schedule(Schedule.spaced("8 seconds")), Effect.forkScoped);
  const strings = Schema.Array(Schema.String);
  const query = { path: strings, properties: Schema.optionalKey(strings) };
  const tools: Tool[] = [
    playtestTool(dataDirectory, launch, authorizeMultiplayer),
    auditTool(acquire),
    {
      name: "studio_query",
      description:
        "Inspect a synced instance by path segments from game, e.g. [ReplicatedStorage, TS, config]. Use properties [Source] to verify a script. Opens this thread's Studio on demand.",
      parameters: query,
      run: (workspace, args) =>
        Effect.gen(function* () {
          const input = yield* Schema.decodeUnknownEffect(Schema.Struct(query))(args);
          const studio = yield* acquire(workspace);
          const result = yield* io(() => studio.query(input));
          return {
            structuredContent: {
              ...result,
              rojoPort: studio.rojo.port,
              companion: studio.companionVersion,
            },
          };
        }),
    },
    {
      name: "studio_run",
      description: "Run Luau in the paired edit place and return its first result.",
      parameters: { code: Schema.NonEmptyString },
      run: (workspace, args) =>
        Effect.gen(function* () {
          const session = yield* acquire(workspace);
          const code = yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(args.code);
          return { structuredContent: yield* io(() => session.run(code)) };
        }),
    },
    {
      name: "studio_logs",
      description: "Read recent output from this thread's paired Studio.",
      parameters: {
        limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
      },
      run: (workspace, args) =>
        Effect.gen(function* () {
          const session = yield* acquire(workspace);
          return {
            structuredContent: {
              entries: yield* io(() =>
                session.logs(typeof args.limit === "number" ? args.limit : 100),
              ),
            },
          };
        }),
    },
    {
      name: "studio_screenshot",
      description: "Capture the paired Studio viewport as a PNG.",
      parameters: {},
      run: (workspace) =>
        Effect.gen(function* () {
          const session = yield* acquire(workspace);
          const { width, height, data, mimeType } = yield* io(session.screenshot);
          return { structuredContent: { width, height }, images: [{ data, mimeType }] };
        }),
    },
  ];
  const connected = (threadId: string, folder: string) => {
    const entry = live.get(threadId);
    return entry &&
      entry.folder === folder &&
      !entry.session.exited() &&
      !unavailable(entry.session)
      ? entry.session
      : undefined;
  };
  const reopenedNote =
    "The hub closed this thread's idle Studio for another thread and reopened it from the worktree. Earlier studio_run changes are gone.";
  const track = (threadId: string, change: 1 | -1) =>
    Effect.map(Clock.currentTimeMillis, (at) => {
      uses.set(threadId, { calls: (uses.get(threadId)?.calls ?? 0) + change, at });
    });
  const managed = (tool: Tool): Tool => ({
    ...tool,
    run: (workspace, args) =>
      Effect.acquireUseRelease(
        track(workspace.threadId, 1),
        () => tool.run(workspace, args),
        () => track(workspace.threadId, -1),
      ).pipe(
        Effect.catchIf(
          (error) => error.message === unresponsiveMessage || error.message === timeoutMessage,
          (error) =>
            Effect.succeed({ isError: true, structuredContent: { message: error.message } }),
        ),
        Effect.map((result) =>
          live.has(workspace.threadId) && reclaimed.delete(workspace.threadId)
            ? {
                ...result,
                structuredContent: Object.assign({}, result.structuredContent, {
                  note: reopenedNote,
                }),
              }
            : result,
        ),
      ),
  });
  return {
    tools: tools.map(managed),
    setMemoryThreshold,
    snapshot,
    acquire,
    open,
    close,
    connected,
    /** The process IDs of each open Studio and its Forge session, with the worktree they serve. */
    processes: (): ReadonlyMap<number, string> =>
      new Map(
        Array.from(live.values()).flatMap(({ session, folder }) =>
          [session.studio.pid, session.forgePid]
            .filter((pid) => pid !== undefined)
            .map((pid): [number, string] => [pid, folder]),
        ),
      ),
    startCompiler,
    stopCompiler,
    release: (id: string) => close(id).pipe(Effect.andThen(stopCompiler(id)), Effect.asVoid),
    watch: SubscriptionRef.changes(state),
  };
});
