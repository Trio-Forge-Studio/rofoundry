import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { applyFiles, collect, delta, mirrorProject, validPath } from "./Mirror.ts";

it("maps Rojo paths only into the managed Windows mirror", () => {
  const project = (path: unknown) => JSON.stringify({ tree: { Shared: { $path: path } } });
  expect(mirrorProject(project("out/shared"))).toBe(project("mirror/out/shared"));
  for (const path of [
    "../out",
    "map/../plugins",
    "C:/Users",
    "/etc",
    "out\\..\\secrets",
    "out//file",
    { optional: "map" },
  ])
    expect(() => mirrorProject(project(path))).toThrow();
  for (const path of [
    "map/../x.lua",
    "map/NUL.lua",
    "out/X.Project.JSON",
    "out/x.lua:alt.lua",
    "include/x.exe",
    "src/a.ts",
    "out/./x.lua",
  ])
    expect(validPath(path)).toBe(false);
});

it("mirrors effects and animations, and games that have no such folders yet", async () => {
  const root = await mkdtemp(join(tmpdir(), "rofoundry-mirror-"));
  try {
    for (const folder of [
      "out",
      "include",
      "map",
      "node_modules/@rbxts",
      "node_modules/@flamework",
    ])
      // eslint-disable-next-line no-await-in-loop -- The nested folders share a parent.
      await mkdir(join(root, folder), { recursive: true });
    expect([...(await collect(root)).keys()]).toEqual([]);
    await mkdir(join(root, "vfx"));
    await writeFile(join(root, "vfx/arc.vfx.json"), "{}");
    expect([...(await collect(root)).keys()]).toEqual(["vfx/arc.vfx.json"]);
    await mkdir(join(root, "animations"));
    await writeFile(join(root, "animations/wave.animation.json"), "{}");
    expect([...(await collect(root)).keys()].toSorted()).toEqual([
      "animations/wave.animation.json",
      "vfx/arc.vfx.json",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("applies binary edits and removals, rejecting invalid batches before writing", async () => {
  const root = await mkdtemp(join(tmpdir(), "rofoundry-mirror-"));
  const file = "map/Map.rbxm";
  const script = "out/shared/config.luau";
  const before = new Map([
    [file, "AAEA"],
    [script, "AQ=="],
  ]);
  const after = new Map([[script, "Aw=="]]);
  try {
    await applyFiles(root, delta(new Map(), before));
    expect(await readFile(join(root, file))).toEqual(Buffer.from([0, 1, 0]));
    await expect(
      applyFiles(root, [
        [file, null],
        ["map/../oops.lua", ""],
      ]),
    ).rejects.toThrow();
    expect(await readFile(join(root, file))).toHaveLength(3);
    await applyFiles(root, delta(before, after));
    await expect(readFile(join(root, file))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(root, script))).toEqual(Buffer.from([3]));
    expect(delta(after, after)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
