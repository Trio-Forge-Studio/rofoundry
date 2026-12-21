import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vitest";

import { fingerprint, mismatches } from "./Fingerprint.ts";

const script = { name: "main", className: "Script", filePaths: ["main.server.luau"] };

function fixture(children: readonly unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), "script proof "));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const folder = join(dir, "game");
  mkdirSync(folder);
  const map = { name: "game", className: "DataModel", children };
  writeFileSync(join(folder, "default.project.json"), JSON.stringify(map));
  writeFileSync(
    join(folder, "sourcemap"),
    'process.stdout.write(require("node:fs").readFileSync(process.argv[2]))',
  );
  writeFileSync(join(folder, "main.server.luau"), "return 1\r\n");
  return { dir, folder, run: () => fingerprint(folder, process.execPath) };
}

it("hashes nested modules and scripts with LF endings and intact path segments", async () => {
  const { run, folder } = fixture([
    {
      name: "ServerScriptService",
      className: "ServerScriptService",
      children: [
        {
          ...script,
          children: [
            {
              name: "a.b",
              className: "ModuleScript",
              filePaths: ["init.meta.json", "init.lua"],
            },
          ],
        },
      ],
    },
  ]);
  writeFileSync(join(folder, "init.lua"), "return 1\n");
  const sha256 = createHash("sha256").update("return 1\n").digest("hex");
  expect(await run()).toEqual([
    { path: ["ServerScriptService", "main", "a.b"], className: "ModuleScript", sha256 },
    { path: ["ServerScriptService", "main"], className: "Script", sha256 },
  ]);
});

it("hashes a JSON module by the Luau source that Rojo generates for it", async () => {
  const { run, folder } = fixture([
    script,
    {
      name: "arc.vfx",
      className: "ModuleScript",
      filePaths: ["arc.vfx.json", "arc.vfx.meta.json"],
    },
  ]);
  writeFileSync(join(folder, "arc.vfx.json"), '{"name":"<A & B>"}');
  // Stands in for `rojo build`, which gets a project file and an output path.
  writeFileSync(
    join(folder, "build"),
    `const fs = require("node:fs");
const { tree } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const source = 'return ' + JSON.stringify(JSON.parse(fs.readFileSync(tree.m0.$path, "utf8")).name);
fs.writeFileSync(process.argv.at(-1), '<Item class="ModuleScript" referent="1">\\n<Properties>' +
  '<string name="Name">m0</string><string name="Source">' +
  source.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replaceAll('"', "&#34;") +
  '</string></Properties></Item>');`,
  );
  const sha256 = createHash("sha256").update('return "<A & B>"').digest("hex");
  expect(await run()).toContainEqual({
    path: ["arc.vfx"],
    className: "ModuleScript",
    sha256,
  });
});

it.each([
  { children: [], reason: /no scripts/ },
  { children: [script, script], reason: /Duplicate/ },
  { children: [{ ...script, filePaths: [] }], reason: /exactly one/ },
  { children: [{ ...script, filePaths: ["a.lua", "b.luau"] }], reason: /exactly one/ },
  { children: [{ ...script, filePaths: ["missing.lua"] }], reason: /ENOENT/ },
  { children: [{ ...script, filePaths: ["../outside.lua"] }], reason: /escapes/ },
  { children: [script, { name: "missing", className: "Folder" }], reason: /Incomplete/ },
])("rejects unprovable sourcemaps ($reason)", async ({ children, reason }) => {
  await expect(fixture(children).run()).rejects.toThrow(reason);
});

it("rejects junctions to sources outside the worktree", async () => {
  const { run, folder, dir } = fixture([{ ...script, filePaths: ["link/outside.lua"] }]);
  writeFileSync(join(dir, "outside.lua"), "return 1");
  symlinkSync(dir, join(folder, "link"), "junction");
  await expect(run()).rejects.toThrow(/escapes/);
});

it("only permits extra runtime paths, preserving class, hash and uniqueness checks", () => {
  const main = { path: ["ServerScriptService", "a.b"], className: "Script", sha256: "abc" };
  const extra = { ...main, path: ["ServerScriptService", "a", "b"] };
  expect(mismatches([main], [extra, main], true)).toEqual([]);
  expect(mismatches([main], [extra], true)).toEqual([expect.stringContaining("Missing")]);
  expect(mismatches([main], [main, extra], false)).toEqual([expect.stringContaining("Extra")]);
  expect(mismatches([main], [main, main], true)).toEqual([expect.stringContaining("Duplicate")]);
  expect(mismatches([main], [{ ...main, className: "LocalScript", sha256: "def" }], true)).toEqual([
    expect.stringContaining("LocalScript"),
    expect.stringContaining("hash"),
  ]);
});
