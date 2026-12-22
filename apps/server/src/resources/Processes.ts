import { readdir, readFile } from "node:fs/promises";
import { cpus, freemem, totalmem } from "node:os";
import * as Schema from "effect/Schema";
import { native } from "./Native.ts";

export const Process = Schema.Struct({
  pid: Schema.Int,
  parent: Schema.Int,
  /** Tells a process from a later one with the same ID. A larger value started later. */
  started: Schema.Finite,
  cpuMs: Schema.Finite,
  bytes: Schema.Finite,
});
export type Process = typeof Process.Type;

/** The computer at one moment, with every process the user can see. */
export const Snapshot = Schema.Struct({
  /** The process that started this server. Rofoundry's own processes descend from it. */
  app: Schema.Int,
  busyMs: Schema.Finite,
  totalMs: Schema.Finite,
  usedBytes: Schema.Finite,
  totalBytes: Schema.Finite,
  processes: Schema.Array(Process),
});
export type Snapshot = typeof Snapshot.Type;

/** Linux counts processor time in ticks of 10 ms and memory in pages of 4 KiB. */
const tickMs = 10;
const pageBytes = 4096;

export function parseLinux(stat: string, statm: string): Process {
  // A process name can hold spaces and parentheses, so the fields start after the last one.
  const end = stat.lastIndexOf(")");
  const fields = stat.slice(end + 2).split(" ");
  const field = (index: number) => Number(fields[index]);
  const [, resident = 0, shared = 0] = statm.split(" ").map(Number);
  return {
    pid: Number.parseInt(stat, 10),
    parent: field(1),
    started: field(19),
    cpuMs: (field(11) + field(12)) * tickMs,
    bytes: Math.max(0, resident - shared) * pageBytes,
  };
}

async function linuxProcesses() {
  const ids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
  const found = await Promise.all(
    ids.map(async (id) => {
      try {
        const [stat, statm] = await Promise.all(
          ["stat", "statm"].map((file) => readFile(`/proc/${id}/${file}`, "utf8")),
        );
        return [parseLinux(stat!, statm!)];
      } catch {
        // The process ended while it was read.
        return [];
      }
    }),
  );
  return found.flat();
}

export async function processes(): Promise<Process[]> {
  if (process.platform === "linux") return linuxProcesses();
  return (await native)?.processes() ?? [];
}

export async function snapshot(): Promise<Snapshot> {
  const times = cpus().map((cpu) => cpu.times);
  const totalMs = times.reduce((sum, t) => sum + t.user + t.nice + t.sys + t.idle + t.irq, 0);
  const totalBytes = totalmem();
  return {
    app: process.ppid,
    busyMs: totalMs - times.reduce((sum, { idle }) => sum + idle, 0),
    totalMs,
    usedBytes: totalBytes - freemem(),
    totalBytes,
    processes: await processes(),
  };
}

export type Usage = { cpuMs: number; bytes: number };

/**
 * Finds who a process works for. `roots` names the owner of some processes, and the processes they
 * started belong to the same owner.
 */
export function ownership(now: ReadonlyArray<Process>, roots: ReadonlyMap<number, string>) {
  const current = new Map(now.map((entry) => [entry.pid, entry]));
  return (entry: Process) => {
    let at: Process | undefined = entry;
    for (let depth = 0; at && depth < 64; depth++) {
      const owner = roots.get(at.pid);
      if (owner !== undefined) return owner;
      const parent = current.get(at.parent);
      // A later process can take the ID of a parent that ended.
      at = parent && parent.started <= at.started ? parent : undefined;
    }
    return undefined;
  };
}

/** The memory of each owner, and the processor time it used since the previous list. */
export function usageByOwner(
  before: ReadonlyArray<Process>,
  now: ReadonlyArray<Process>,
  roots: ReadonlyMap<number, string>,
) {
  const earlier = new Map(before.map((entry) => [entry.pid, entry]));
  const ownerOf = ownership(now, roots);
  const usage = new Map<string, Usage>();
  for (const entry of now) {
    const owner = ownerOf(entry);
    if (owner === undefined) continue;
    const last = earlier.get(entry.pid);
    const total = usage.get(owner) ?? { cpuMs: 0, bytes: 0 };
    total.cpuMs += entry.cpuMs - (last?.started === entry.started ? last.cpuMs : 0);
    total.bytes += entry.bytes;
    usage.set(owner, total);
  }
  return usage;
}
