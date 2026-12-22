import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { applyFiles, collect, delta, mirrorProject, validPath } from "./Mirror.ts";

it("maps Rojo paths only into the managed Windows mirror", () => {
  const project = (path: unknown) => JSON.stringify({ tree: { Shared: { $path: path } } });
  expect(mirrorProject(project("out/shared"))).toEqual({
    project: project("mirror/out/shared"),
    roots: ["out/shared"],
  });
  for (const path of [
    "../out",
    "map/../plugins",
    "C:/Users",
    "/etc",
    "out\\..\\secrets",
    "out//file",
    ".",
    "map/default.project.json",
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
    "src/a.lua",
    "mapped/a.lua",
    "out/./x.lua",
  ])
    expect(validPath(path, ["out", "include", "map"])).toBe(false);
});

it("mirrors whatever the game maps, and nothing else", async () => {
  const root = await mkdtemp(join(tmpdir(), "rofoundry-mirror-"));
  try {
    const { roots } = mirrorProject(
      JSON.stringify({
        tree: {
          Models: { $path: "models" },
          Nest: { $path: "assets/Nest.rbxm" },
          Empty: { $path: "vfx" },
        },
      }),
    );
    for (const folder of ["models/dragons", "assets", "src"])
      // eslint-disable-next-line no-await-in-loop -- The nested folders share a parent.
      await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, "models/dragons/ember.mesh.json"), "{}");
    await writeFile(join(root, "models/.gitkeep"), "");
    await writeFile(join(root, "assets/Nest.rbxm"), "nest");
    await writeFile(join(root, "assets/Unmapped.rbxm"), "unmapped");
    await writeFile(join(root, "src/secret.json"), "{}");
    await expect(collect(root, roots)).rejects.toThrow('maps "vfx", which does not exist');
    await mkdir(join(root, "vfx"));
    const files = await collect(root, roots);
    expect([...files.keys()].toSorted()).toEqual([
      "assets/Nest.rbxm",
      "models/dragons/ember.mesh.json",
    ]);
    const mirror = join(root, "mirror");
    await applyFiles(mirror, roots, delta(new Map(), files));
    expect(await readFile(join(mirror, "assets/Nest.rbxm"), "utf8")).toBe("nest");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("applies binary edits and removals, rejecting invalid batches before writing", async () => {
  const root = await mkdtemp(join(tmpdir(), "rofoundry-mirror-"));
  const roots = ["map", "out/shared"];
  const file = "map/Map.rbxm";
  const script = "out/shared/config.luau";
  const before = new Map([
    [file, "AAEA"],
    [script, "AQ=="],
  ]);
  const after = new Map([[script, "Aw=="]]);
  try {
    await applyFiles(root, roots, delta(new Map(), before));
    expect(await readFile(join(root, file))).toEqual(Buffer.from([0, 1, 0]));
    await expect(
      applyFiles(root, roots, [
        [file, null],
        ["map/../oops.lua", ""],
      ]),
    ).rejects.toThrow();
    expect(await readFile(join(root, file))).toHaveLength(3);
    await applyFiles(root, roots, delta(before, after));
    await expect(readFile(join(root, file))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(root, script))).toEqual(Buffer.from([3]));
    expect(delta(after, after)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
