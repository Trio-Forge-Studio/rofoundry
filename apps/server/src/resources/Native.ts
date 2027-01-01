import type { Process } from "./Processes.ts";

const systemProcessInformation = 5;
const bufferTooSmall = 0xc0000004;
const setQuota = 0x0100;
const terminate = 0x0001;
const queryLimitedInformation = 0x1000;
const basicLimits = 2;
const cpuRateControl = 15;
const limitPriorityClass = 0x20;
const rateEnabled = 0x1;
const rateHardCap = 0x4;

export const priorities = { normal: 0x20, belowNormal: 0x4000, idle: 0x40 } as const;
export interface Limits {
  readonly priority: keyof typeof priorities;
  /** The largest share of the computer's processor time, from 0 to 1. */
  readonly cpuShare?: number;
}

/** Windows calls without a Node API: one list of all processes, and one job that limits a group. */
async function load() {
  const { default: koffi } = await import("koffi");
  const query = koffi
    .load("ntdll.dll")
    .func("int32 __stdcall NtQuerySystemInformation(int32, _Out_ void *, uint32, _Out_ uint32 *)");
  const kernel = koffi.load("kernel32.dll");
  const createJob = kernel.func("void * __stdcall CreateJobObjectW(void *, str16)");
  const setJob = kernel.func(
    "bool __stdcall SetInformationJobObject(void *, int32, void *, uint32)",
  );
  const assign = kernel.func("bool __stdcall AssignProcessToJobObject(void *, void *)");
  const open = kernel.func("void * __stdcall OpenProcess(uint32, bool, uint32)");
  const close = kernel.func("bool __stdcall CloseHandle(void *)");
  const memoryInfo = kernel.func(
    "int32 __stdcall K32GetProcessMemoryInfo(void *, _Out_ void *, uint32)",
  );

  let buffer = Buffer.alloc(1024 * 1024);
  function processes(): Process[] {
    const needed = [0];
    let status = query(systemProcessInformation, buffer, buffer.length, needed);
    for (let attempt = 0; status >>> 0 === bufferTooSmall && attempt < 4; attempt++) {
      buffer = Buffer.alloc(needed[0]! + 256 * 1024);
      status = query(systemProcessInformation, buffer, buffer.length, needed);
    }
    if (status !== 0) return [];
    const found: Process[] = [];
    // SYSTEM_PROCESS_INFORMATION on 64-bit Windows. Its times are in units of 100 ns.
    for (let at = 0; ;) {
      const number = (offset: number) => Number(buffer.readBigInt64LE(at + offset));
      const pid = number(80);
      // Process 0 stands for the idle time.
      if (pid)
        found.push({
          pid,
          parent: number(88),
          started: number(32),
          cpuMs: (number(40) + number(48)) / 10_000,
          bytes: number(8),
        });
      const next = buffer.readUInt32LE(at);
      if (!next) return found;
      at += next;
    }
  }

  const job: unknown = createJob(null, null);
  let capped = false;
  return {
    processes,
    /** Studio reports its entire working set. The process list counts private pages only. */
    workingSets(pids: number[]) {
      const sizes = new Map<number, number>();
      // PROCESS_MEMORY_COUNTERS on 64-bit Windows. WorkingSetSize follows PeakWorkingSetSize.
      const counters = Buffer.alloc(72);
      for (const pid of pids) {
        const handle: unknown = open(queryLimitedInformation, false, pid);
        if (!handle) continue;
        try {
          if (memoryInfo(handle, counters, counters.length))
            sizes.set(pid, Number(counters.readBigUInt64LE(16)));
        } finally {
          close(handle);
        }
      }
      return sizes;
    },
    /** Applies to every process in the group at once, and to those they start later. */
    limit({ priority, cpuShare }: Limits) {
      const basic = Buffer.alloc(64);
      basic.writeUInt32LE(limitPriorityClass, 16);
      basic.writeUInt32LE(priorities[priority], 56);
      setJob(job, basicLimits, basic, basic.length);
      // Windows refuses to turn off a cap that was never set.
      if (cpuShare === undefined && !capped) return;
      const rate = Buffer.alloc(8);
      if (cpuShare !== undefined) {
        rate.writeUInt32LE(rateEnabled | rateHardCap, 0);
        rate.writeUInt32LE(Math.round(cpuShare * 10_000), 4);
      }
      if (setJob(job, cpuRateControl, rate, rate.length)) capped = cpuShare !== undefined;
    },
    /** Adds a process and everything it starts to the limited group. */
    adopt(pid: number) {
      const handle: unknown = open(setQuota | terminate, false, pid);
      if (!handle) return;
      assign(job, handle);
      close(handle);
    },
  };
}

/** Missing outside Windows and where the library cannot load. Rofoundry then sets no limits. */
export const native =
  process.platform === "win32" ? load().catch(() => undefined) : Promise.resolve(undefined);
