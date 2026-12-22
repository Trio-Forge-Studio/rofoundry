import type { ChildProcess } from "node:child_process";
import { availableParallelism, setPriority } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import type { ResourcePreset } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { native, type Limits } from "./Native.ts";
import { ownership, processes } from "./Processes.ts";

interface Rules extends Limits {
  /** Linux has no processor cap without root, so there the priority does all the work. */
  readonly nice: number;
  /** Builds and renders that can run together. */
  readonly heavyTasks: number;
  /** Agents take turns with one Studio whatever the free memory. */
  readonly oneStudio: boolean;
}

const cores = availableParallelism();
export const presets: Record<ResourcePreset, Rules> = {
  economy: {
    priority: "idle",
    cpuShare: Math.max(0.25, 1 / cores),
    nice: 15,
    heavyTasks: 1,
    oneStudio: true,
  },
  // Windows gives a low priority only the processor time that nothing else wants, so the share
  // of the agents follows the load of the computer by itself.
  automatic: {
    priority: "belowNormal",
    nice: 5,
    heavyTasks: Math.max(2, Math.floor(cores / 4)),
    oneStudio: false,
  },
  performance: { priority: "normal", nice: 0, heavyTasks: 1000, oneStudio: false },
};

let rules = presets.automatic;
const heavy = Semaphore.makeUnsafe(rules.heavyTasks);
const adopted = new Map<number, string>();
const exits = new Map<number, Promise<void>>();

/** The processes the hub started for agents and their tools, with the worktree each works in. */
export const adoptedProcesses: ReadonlyMap<number, string> = adopted;
export const oneStudio = () => rules.oneStudio;

function renice(pid: number) {
  try {
    setPriority(pid, rules.nice);
  } catch {
    // It ended, or Linux refuses to raise a priority again. The next process gets the new one.
  }
}

export const applyPreset = Effect.fn("Workload.applyPreset")(function* (preset: ResourcePreset) {
  rules = presets[preset];
  yield* heavy.resize(rules.heavyTasks);
  if (process.platform !== "linux") {
    const api = yield* Effect.promise(() => native);
    api?.limit(rules);
    return;
  }
  const running = yield* Effect.promise(() => processes().catch(() => []));
  const ownerOf = ownership(running, adopted);
  for (const entry of running) if (ownerOf(entry) !== undefined) renice(entry.pid);
});

/** Puts a process that the hub started for an agent, and all it starts, under the preset. */
export function adopt<T extends ChildProcess>(child: T, folder: string): T {
  const { pid } = child;
  if (pid === undefined) return child;
  adopted.set(pid, folder);
  exits.set(
    pid,
    new Promise((exited) => {
      child.once("exit", () => {
        adopted.delete(pid);
        exits.delete(pid);
        exited();
      });
    }),
  );
  if (process.platform === "linux") renice(pid);
  else void native.then((api) => adopted.has(pid) && api?.adopt(pid));
  return child;
}

const exitsOf = (folder: string) =>
  [...exits].flatMap(([pid, exit]) => (adopted.get(pid) === folder ? [exit] : []));
/** An agent whose command still runs does not exit by itself. */
const exitGraceMs = 2000;

/**
 * Notes what runs for a worktree before its agent stops, because an agent that ends leaves the
 * commands it started running. The result waits for the agent to save its session and exit, then
 * ends the rest.
 */
export async function leftovers(folder: string): Promise<() => Promise<void>> {
  if (!exitsOf(folder).length) return async () => {};
  const before = await processes();
  const ownerBefore = ownership(before, adopted);
  const noted = new Map(
    before.flatMap((entry) =>
      ownerBefore(entry) === folder ? [[entry.pid, entry.started] as const] : [],
    ),
  );
  return async () => {
    await Promise.race([
      Promise.all(exitsOf(folder)),
      sleep(exitGraceMs, undefined, { ref: false }),
    ]);
    const now = await processes();
    const roots = new Map(
      now.flatMap(({ pid, started }) =>
        noted.get(pid) === started ? [[pid, folder] as const] : [],
      ),
    );
    const ownerOf = ownership(now, roots);
    for (const entry of now) {
      if (ownerOf(entry) !== folder) continue;
      try {
        process.kill(entry.pid, "SIGKILL");
      } catch {
        // It ended by itself.
      }
    }
  };
}

/** Runs a build or a render once the preset has room for it. */
export const heavyTask = <A, E, R>(task: Effect.Effect<A, E, R>) => heavy.withPermit(task);
