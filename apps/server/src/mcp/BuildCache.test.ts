import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { build } from "./Build.ts";

vi.mock("../toolchain/Toolchain.ts", async (original) => ({
  ...(await original<typeof import("../toolchain/Toolchain.ts")>()),
  toolDirectories: (home: string) => [join(home, "bun")],
  prepare: (_home: string, folder: string) =>
    Effect.sync(() => {
      // As `bun install` does when there is nothing to install.
      writeFileSync(join(folder, "node_modules/.bin/forge.exe"), "forge");
      return { bun: process.execPath, rojo: "rojo", env: process.env };
    }),
}));

// Node runs this file for `bun x`. The word BAD in a source or the tsconfig fails the compile.
const tool = `
const fs = require("node:fs");
if (!process.argv.includes("forge")) {
  console.log(JSON.stringify({ number_of_files: fs.readdirSync("src").length, diagnostics: [] }));
  process.exit();
}
fs.appendFileSync(".forge/compiles", "x");
const read = (file) => fs.readFileSync(file, "utf8");
const files = fs.readdirSync("src").map((name) => ["src/" + name, read("src/" + name)]);
const diagnostics = [["tsconfig.json", read("tsconfig.json")], ...files]
  .filter(([, text]) => text.includes("BAD"))
  .map(([file]) => ({ file, message: "bad", severity: "error" }));
fs.mkdirSync("out", { recursive: true });
if (!diagnostics.length)
  for (const [file, text] of files) fs.writeFileSync(file.replace("src", "out"), text);
if (fs.existsSync(".forge/during.cjs")) require(process.cwd() + "/.forge/during.cjs");
const session = fs.existsSync(".forge/current") ? { sessionId: read(".forge/current") } : {};
const data = { ...session, errors: diagnostics.length, diagnostics };
console.log(JSON.stringify(data.errors ? { ok: false, error: { details: data } } : { ok: true, data }));
process.exitCode = data.errors ? 1 : 0;
`;

function game() {
  const home = mkdtempSync(join(tmpdir(), "rofoundry build "));
  onTestFinished(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  const folder = join(home, "game");
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  };
  write("x", tool);
  write("tsconfig.json", "{}");
  write("src/main.ts", "let a = 1;");
  write("node_modules/types/index.d.ts", "type A = 1;");
  write("node_modules/.bin/forge.exe", "forge");
  write(".git/info/exclude", "");
  write(".forge/compiles", "");
  write("../bun/bun.exe", "bun");
  return {
    folder,
    write,
    compiles: () => readFileSync(join(folder, ".forge/compiles"), "utf8").length,
    run: (signal?: AbortSignal) =>
      Effect.runPromise(build(home, folder), signal && { signal }).then((r) => r.structuredContent),
  };
}
type Game = ReturnType<typeof game>;

it("repeats a pass while nothing changed, also after an install elsewhere touched the packages", async () => {
  const { folder, run, compiles } = game();
  const first = await run();
  expect(first).toMatchObject({ ok: true, filesLinted: 1 });
  expect(await run()).toEqual(first);
  utimesSync(join(folder, "node_modules/types/index.d.ts"), new Date(), new Date());
  expect(await run()).toEqual(first);
  expect(compiles()).toBe(1);
});

/** Writes text of the same length and puts the old modification time back. */
function disguise({ folder, write }: Game, file: string, text: string) {
  const { mtime, size } = statSync(join(folder, file));
  write(file, text);
  utimesSync(join(folder, file), mtime, mtime);
  expect(statSync(join(folder, file)).size).toBe(size);
}

it.each<[string, boolean, (game: Game) => void]>([
  ["a source with the same size and time", false, (g) => disguise(g, "src/main.ts", "let BAD=1;")],
  ["a new source", false, (g) => g.write("src/new.ts", "BAD")],
  ["a config", false, (g) => g.write("tsconfig.json", "BAD")],
  [
    "a package with the same size and time",
    true,
    (g) => disguise(g, "node_modules/types/index.d.ts", "type A = 2;"),
  ],
  ["the lint exclusions of Git", true, (g) => g.write(".git/info/exclude", "src/main.ts")],
  ["a tool", true, (g) => g.write("../bun/bun.exe", "bun 2")],
  ["an edited output", true, (g) => g.write("out/main.ts", "let a = 2;")],
  ["a deleted output", true, (g) => rmSync(join(g.folder, "out/main.ts"))],
])("compiles again after a change to %s", async (_, ok, change) => {
  const fixture = game();
  // The packages of a game are older than its builds, so only their timestamps are compared.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
  onTestFinished(() => void vi.useRealTimers());
  await fixture.run();
  change(fixture);
  expect(await fixture.run()).toMatchObject({ ok });
  expect(fixture.compiles()).toBe(2);
  expect(existsSync(join(fixture.folder, "out/main.ts"))).toBe(true);
});

it("sees a change to a large map, and does not compile twice for one saved just before", async () => {
  const fixture = game();
  const { folder, write, run, compiles } = fixture;
  const wait = `const end = Date.now() + 500; while (Date.now() < end);`;
  onTestFinished(() => void vi.useRealTimers());
  write(".forge/during.cjs", wait);
  write("map/town.rbxm", "a".repeat(2_000_000));
  const first = run();
  await vi.waitFor(() => expect(compiles()).toBe(1), 10_000);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
  await first;
  rmSync(join(folder, ".forge/during.cjs"));
  await run();
  expect(compiles()).toBe(1);
  disguise(fixture, "map/town.rbxm", "b".repeat(2_000_000));
  await run();
  expect(compiles()).toBe(2);
});

it("never repeats a failure, and returns to the pass of a reverted edit", async () => {
  const { write, run, compiles } = game();
  await run();
  write("src/main.ts", "BAD");
  expect(await run()).toMatchObject({ ok: false });
  expect(await run()).toMatchObject({ ok: false });
  expect(compiles()).toBe(3);
  write("src/main.ts", "let a = 1;");
  expect(await run()).toMatchObject({ ok: true });
  expect(compiles()).toBe(3);
});

it.each([
  ["changed", `fs.writeFileSync("src/main.ts", "BAD")`, false],
  [
    "changed and changed back",
    `fs.writeFileSync("src/main.ts", "BAD"); fs.writeFileSync("src/main.ts", "let a = 1;")`,
    true,
  ],
])("does not trust a build whose source %s while it ran", async (_, edit, ok) => {
  const { folder, write, run, compiles } = game();
  write(".forge/during.cjs", `const fs = require("node:fs"); ${edit};`);
  expect(await run()).toMatchObject({ ok: true });
  rmSync(join(folder, ".forge/during.cjs"));
  expect(await run()).toMatchObject({ ok });
  expect(compiles()).toBe(2);
});

it("compiles again after an interrupted build", async () => {
  const { folder, write, run, compiles } = game();
  write(".forge/during.cjs", "setTimeout(() => {}, 60_000);");
  const controller = new AbortController();
  const stopped = run(controller.signal).catch(() => "interrupted");
  await vi.waitFor(() => expect(existsSync(join(folder, "out/main.ts"))).toBe(true), 10_000);
  controller.abort();
  expect(await stopped).toBe("interrupted");
  rmSync(join(folder, ".forge/during.cjs"));
  expect(await run()).toMatchObject({ ok: true });
  expect(compiles()).toBe(2);
});

it("compiles once for two builds at the same time", async () => {
  const { run, compiles } = game();
  const [first, second] = await Promise.all([run(), run()]);
  expect(second).toEqual(first);
  expect(compiles()).toBe(1);
});

it("repeats a session's answer only until its compiler runs again or the session ends", async () => {
  const { folder, write, run, compiles } = game();
  const log = join(folder, ".forge/logs/compiler.log");
  write(".forge/current", "one");
  write(".forge/sessions/one/supervisor.id", JSON.stringify({ pid: process.pid }));
  write(".forge/logs/compiler.log", "Found 0 errors.\n");
  await run();
  await run();
  expect(compiles()).toBe(1);
  await sleep(20);
  appendFileSync(log, "Found 1 error.\n");
  await run();
  await run();
  expect(compiles()).toBe(2);
  rmSync(join(folder, ".forge/current"));
  await run();
  await run();
  expect(compiles()).toBe(3);
});
