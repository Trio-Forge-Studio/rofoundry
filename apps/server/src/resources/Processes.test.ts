import { expect, it } from "vitest";
import { native } from "./Native.ts";
import { parseLinux, type Process, usageByOwner } from "./Processes.ts";

const entry = (pid: number, parent: number, started: number, cpuMs = 0, bytes = 1): Process => ({
  pid,
  parent,
  started,
  cpuMs,
  bytes,
});

it.runIf(process.platform === "win32")(
  "reads the current working set and skips missing processes",
  async () => {
    const api = await native;
    const sizes = api!.workingSets([process.pid, 0]);
    expect([...sizes.keys()]).toEqual([process.pid]);
    const rss = process.memoryUsage.rss();
    expect(Math.abs(sizes.get(process.pid)! - rss)).toBeLessThan(1024 * 1024);
  },
);

it("gives each process to the nearest owner above it", () => {
  const before = [entry(1, 0, 1, 100), entry(2, 1, 2, 50), entry(3, 2, 3, 10)];
  const now = [
    entry(1, 0, 1, 130),
    entry(2, 1, 2, 90),
    entry(3, 2, 3, 15),
    entry(4, 3, 4, 7),
    entry(9, 0, 1, 500),
  ];
  const usage = usageByOwner(
    before,
    now,
    new Map([
      [1, "app"],
      [2, "thread"],
    ]),
  );
  expect(Object.fromEntries(usage)).toEqual({
    app: { cpuMs: 30, bytes: 1 },
    thread: { cpuMs: 52, bytes: 3 },
  });
});

it("does not mistake a reused process ID for the earlier process", () => {
  const before = [entry(2, 1, 2, 900)];
  // Process 2 ended and its ID went to a later process, which did not start process 3.
  const now = [entry(2, 1, 8, 20), entry(3, 2, 5, 40)];
  const usage = usageByOwner(before, now, new Map([[2, "thread"]]));
  expect(Object.fromEntries(usage)).toEqual({ thread: { cpuMs: 20, bytes: 1 } });
});

it("reads a Linux process whose name holds spaces and parentheses", () => {
  const stat =
    "42 (a) b (c)) S 7 42 42 0 -1 4194560 1 2 3 4 150 50 0 0 20 0 11 0 98765 1000 200 0 0";
  expect(parseLinux(stat, "500 200 50 1 0 90 0\n")).toEqual({
    pid: 42,
    parent: 7,
    started: 98765,
    cpuMs: 2000,
    bytes: 150 * 4096,
  });
});
