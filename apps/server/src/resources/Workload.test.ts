import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants, getPriority } from "node:os";
import { createInterface } from "node:readline";
import * as Effect from "effect/Effect";
import { afterEach, expect, it, vi } from "vitest";
import { snapshot, usageByOwner } from "./Processes.ts";
import { adopt, adoptedProcesses, applyPreset, heavyTask, leftovers } from "./Workload.ts";

afterEach(() => Effect.runPromise(applyPreset("automatic")));

/** A process that starts another one, as an agent starts its tools, and prints its ID. Detached, because Node on Windows otherwise ends it together with its parent. */
const agent = `
const child = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true, windowsHide: true });
console.log(String(child.pid));
process.stdin.on("end", () => { child.kill(); process.exit(); }).resume();
`;

it.runIf(process.platform === "win32")(
  "a preset change reaches the tools a running agent already started",
  async () => {
    await Effect.runPromise(applyPreset("automatic"));
    const child = adopt(
      spawn(process.execPath, ["-e", agent], { stdio: ["pipe", "pipe", "ignore"] }),
      "worktree",
    );
    const [line] = await once(createInterface({ input: child.stdout }), "line");
    const tool = Number(line);
    const { PRIORITY_BELOW_NORMAL, PRIORITY_LOW, PRIORITY_NORMAL } = constants.priority;
    expect(getPriority(tool)).toBe(PRIORITY_BELOW_NORMAL);
    await Effect.runPromise(applyPreset("economy"));
    expect(getPriority(tool)).toBe(PRIORITY_LOW);
    await Effect.runPromise(applyPreset("performance"));
    expect(getPriority(tool)).toBe(PRIORITY_NORMAL);

    const { processes } = await snapshot();
    const usage = usageByOwner([], processes, adoptedProcesses).get("worktree");
    const measured = processes.filter(({ pid }) => pid === tool || pid === child.pid);
    expect(measured).toHaveLength(2);
    expect(usage?.bytes).toBeGreaterThanOrEqual(measured[0]!.bytes + measured[1]!.bytes);

    child.stdin.end();
    await once(child, "exit");
    expect(adoptedProcesses.size).toBe(0);
  },
);

it("ends the commands that a stopped agent leaves running", async () => {
  const child = adopt(
    spawn(process.execPath, ["-e", agent], { stdio: ["pipe", "pipe", "ignore"] }),
    "stopped",
  );
  const [line] = await once(createInterface({ input: child.stdout }), "line");
  const tool = Number(line);
  const end = await leftovers("stopped");
  child.kill("SIGKILL");
  await once(child, "exit");
  expect(process.kill(tool, 0)).toBe(true);
  await end();
  await vi.waitFor(() => expect(() => process.kill(tool, 0)).toThrow());
});

it("Economy runs one build at a time, and a faster preset lets the others start", async () => {
  await Effect.runPromise(applyPreset("economy"));
  let running = 0;
  const finish = Promise.withResolvers<void>();
  const build = heavyTask(
    Effect.promise(() => {
      running++;
      return finish.promise;
    }),
  );
  const builds = [1, 2, 3].map(() => Effect.runPromise(build));
  await vi.waitFor(() => expect(running).toBe(1));
  await Effect.runPromise(applyPreset("performance"));
  await vi.waitFor(() => expect(running).toBe(3));
  finish.resolve();
  await Promise.all(builds);
});
