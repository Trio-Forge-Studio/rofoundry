import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ProjectId, ResourcePreset, type ResourceState, ThreadId } from "@rofoundry/contracts";
import { inArray } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { Database } from "../persistence/Database.ts";
import { threads } from "../persistence/schema.ts";
import { problem } from "../threads/Conversation.ts";
import { host, inLinuxEngine } from "../wsl/Channel.ts";
import { Snapshot, snapshot, usageByOwner, type Usage } from "./Processes.ts";
import { adoptedProcesses, applyPreset } from "./Workload.ts";

const app = "";
const share = (part: number, whole: number) =>
  whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0;

/** Under WSL2 the agents run in Linux. The desktop, Blender and every Studio run on Windows. */
interface Sample {
  readonly server: Snapshot;
  readonly windows: Snapshot | undefined;
}
const sample = Effect.tryPromise({
  try: async (): Promise<Sample> => {
    const [server, windows] = await Promise.all([
      snapshot(),
      inLinuxEngine ? host(Snapshot, "resources") : undefined,
    ]);
    return { server, windows };
  },
  catch: () => problem("Could not read the computer's activity."),
});

export const make = Effect.fn("Resources.make")(function* (
  dataDirectory: string,
  studios: () => ReadonlyMap<number, string>,
) {
  const database = yield* Database;
  const file = join(dataDirectory, "resource-preset");
  let preset = yield* Effect.tryPromise({
    try: () => readFile(file, "utf8"),
    catch: () => problem("No saved preset."),
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(ResourcePreset)),
    Effect.orElseSucceed((): ResourcePreset => "automatic"),
  );
  const applyOnWindows = (next: ResourcePreset) =>
    inLinuxEngine
      ? Effect.tryPromise({
          try: () => host(Schema.Void, "preset", [next]),
          catch: () => problem("Could not apply the preset on Windows."),
        })
      : Effect.void;
  yield* Effect.ignore(applyOnWindows(preset));
  yield* applyPreset(preset);
  const guard = Semaphore.makeUnsafe(1);
  const setPreset = Effect.fn("Resources.setPreset")(
    function* (next: ResourcePreset) {
      // First, so that a refused preset is neither saved nor applied to the agents.
      yield* applyOnWindows(next);
      yield* Effect.tryPromise({
        try: async () => {
          await writeFile(file + ".tmp", next);
          await rename(file + ".tmp", file);
        },
        catch: () => problem("Could not save the preset."),
      });
      preset = next;
      yield* applyPreset(next);
    },
    Effect.uninterruptible,
    guard.withPermits(1),
  );

  const compare = Effect.fnUntraced(function* (before: Sample, now: Sample) {
    const usage = new Map<string, Usage>();
    const add = (
      earlier: Snapshot,
      later: Snapshot,
      roots: ReadonlyArray<ReadonlyMap<number, string>>,
    ) => {
      const owners = new Map([[later.app, app], ...roots.flatMap((entries) => [...entries])]);
      for (const [owner, part] of usageByOwner(earlier.processes, later.processes, owners)) {
        const total = usage.get(owner) ?? { cpuMs: 0, bytes: 0 };
        usage.set(owner, {
          cpuMs: total.cpuMs + part.cpuMs,
          bytes: total.bytes + part.bytes,
        });
      }
    };
    if (now.windows && before.windows) {
      add(before.server, now.server, [adoptedProcesses]);
      add(before.windows, now.windows, [studios()]);
    } else add(before.server, now.server, [adoptedProcesses, studios()]);

    const computer = now.windows ?? now.server;
    const last = before.windows ?? before.server;
    const elapsed = computer.totalMs - last.totalMs;
    const report = ({ cpuMs, bytes }: Usage) => ({
      cpu: share(cpuMs, elapsed),
      memoryBytes: bytes,
    });
    const rows = yield* database
      .select({
        threadId: threads.id,
        projectId: threads.projectId,
        title: threads.title,
        folder: threads.folder,
      })
      .from(threads)
      .where(inArray(threads.folder, [...usage.keys()]))
      .pipe(Effect.mapError(() => problem("Could not read the threads.")));
    // Work outside a thread's worktree, such as a Blender render, counts as Rofoundry's own.
    const rest = { cpuMs: 0, bytes: 0 };
    const known = new Set(rows.map(({ folder }) => folder));
    for (const [owner, part] of usage) {
      if (known.has(owner)) continue;
      rest.cpuMs += part.cpuMs;
      rest.bytes += part.bytes;
    }
    return {
      computer: {
        cpu: share(computer.busyMs - last.busyMs, elapsed),
        memoryBytes: computer.usedBytes,
        totalBytes: computer.totalBytes,
      },
      app: report(rest),
      threads: rows.map(({ threadId, projectId, title, folder }) => {
        const { cpu, memoryBytes } = report(usage.get(folder)!);
        return {
          threadId: ThreadId.make(threadId),
          projectId: ProjectId.make(projectId),
          title,
          cpu,
          memoryBytes,
        };
      }),
    } satisfies ResourceState;
  });

  return {
    preset: Effect.sync(() => preset),
    setPreset,
    /** Samples only while someone watches. */
    watch: Stream.unwrap(
      Effect.map(sample, (first) => {
        let before = first;
        const next = Effect.gen(function* () {
          const now = yield* sample;
          const state = yield* compare(before, now);
          before = now;
          return state;
        });
        return Stream.concat(
          Stream.fromEffect(Effect.delay(next, "500 millis")),
          Stream.forever(Stream.fromEffect(Effect.delay(next, "2 seconds"))),
        );
      }),
    ),
  };
});
