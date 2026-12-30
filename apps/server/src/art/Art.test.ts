import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile, cp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isArtProblem, type ArtEntry, ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { it, expect, onTestFinished } from "vitest";
import { tools, list, preview as open, importModel, importAnimation } from "./Art.ts";
import { sdk } from "./Blender.ts";
import * as Store from "./Store.ts";

const template = join(sdk, "../game-template/template");
async function setup() {
  const folder = await mkdtemp(join(tmpdir(), "rf-art-test-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const workspace = {
    folder,
    threadId: ThreadId.make(randomUUID()),
    projectId: ProjectId.make(randomUUID()),
  };
  const available = tools(() => Effect.succeed(workspace), template);
  async function call(name: string, args: Record<string, unknown>) {
    const tool = available.find((t) => t.name === name)!;
    return Effect.runPromise(tool.run(workspace, args));
  }
  return { folder, workspace, call };
}

const preview = await readFile(join(sdk, "presets/R6.glb"));
/** Saves a revision as a build does. The files are fixtures and only the preview is real. */
async function saved(folder: string, draft: Partial<Store.Draft> & { file: string }, mark = "1") {
  const data = (name: string) => Buffer.from(draft.file + name + mark).toString("base64");
  const dir = await Store.directory(folder, "art");
  const rev = await Store.save(
    dir,
    { kind: "model", preset: "R6", rig: "R6", name: draft.file, loop: false, ...draft },
    {
      facts: { rig: "R6", duration: draft.kind === "animation" ? 1 : 0, joints: ["Torso"] },
      output: "",
      source: data("source"),
      preview: preview.toString("base64"),
      product: data("product"),
      sheet: data("sheet"),
    },
  );
  await Store.atomic(dir, draft.file + ".json", JSON.stringify(rev));
  return rev;
}

it("creates drafts only from valid slugs and compatible skeletons", async () => {
  const { folder, call } = await setup();
  const file = "salute";
  const start = { kind: "animation", file, preset: "R6" } as const;
  await Promise.all(
    [
      { ...start, file: "../foo" },
      { ...start, preset: "Static" },
      { ...start, preset: "Custom" },
      { ...start, file: "con" },
    ].map(async (args) => {
      expect((await call("art_create", args)).isError).toBe(true);
    }),
  );
  expect((await call("art_create", start)).isError).toBeFalsy();
  expect((await call("art_create", start)).isError).toBe(true);
  expect((await call("art_list", {})).structuredContent).toMatchObject({
    assets: [{ file, draft: true }],
  });
  expect((await call("art_build", { file, edited: true })).isError).toBe(true);
  expect(await Effect.runPromise(list(folder))).toEqual([]);
});

it("reads scripts only from Python files inside the worktree", async () => {
  const { folder, call } = await setup();
  await call("art_create", { kind: "model", file: "crate", preset: "Static" });
  await writeFile(join(folder, "notes.txt"), "x");
  await Promise.all(
    ["../outside.py", "C:/outside.py", "/outside.py", "notes.txt", "missing.py"].map(
      async (path) => {
        expect((await call("art_execute", { file: "crate", path })).isError).toBe(true);
      },
    ),
  );
  expect(
    (await call("art_execute", { file: "crate", path: "a.py", script: "pass" })).structuredContent
      .message,
  ).toContain("not both");
});

it("gives an older game the loaders it lacks and warns about removed tools", async () => {
  const { folder, call } = await setup();
  const guide = async () => (await call("art_inspect", {})).structuredContent;
  await writeFile(join(folder, "AGENTS.md"), "Call animation_validate first.");
  expect((await guide()).setup).toMatchObject({
    files: {
      "src/server/model.ts": expect.stringContaining("loadModel"),
      "src/shared/animation.ts": expect.stringContaining("playAnimation"),
    },
    "default.project.json": expect.stringContaining("ServerStorage"),
    instructions: expect.stringContaining("art_*"),
  });
  await Promise.all(
    ["AGENTS.md", "default.project.json", "src/server/model.ts", "src/shared/animation.ts"].map(
      (file) => cp(join(template, file), join(folder, file)),
    ),
  );
  expect(await guide()).not.toHaveProperty("setup");
});

it("keeps the other assets available when a manifest is unreadable, and can delete it", async () => {
  const { folder, call } = await setup();
  await saved(folder, { file: "knight" });
  await writeFile(join(folder, "art", "broken.json"), "<<<<<<< HEAD");
  const rows = await Effect.runPromise(list(folder));
  expect(rows).toMatchObject([
    { file: "broken", error: expect.stringContaining("broken.json") },
    { file: "knight", rig: "R6" },
  ]);
  expect((await call("art_list", {})).structuredContent).toMatchObject({
    assets: [{ file: "broken" }, { file: "knight" }],
  });
  expect(await Store.sync(folder)).toEqual([expect.stringContaining("broken.json")]);
  expect((await call("art_delete", { file: "broken" })).isError).toBeFalsy();
  expect(await Effect.runPromise(list(folder))).toHaveLength(1);
});

it("writes every file of an older game when a build and a tool prepare it at once", async () => {
  const { folder } = await setup();
  const files = Array.from({ length: 8 }, (_, i) => `wave-${i}`);
  await Array.fromAsync(files, (file) => saved(folder, { file, kind: "animation" }));
  expect(await Promise.all([Store.sync(folder), Store.sync(folder)])).toEqual([[], []]);
  expect(await readdir(join(folder, "animations"))).toEqual([
    ".gitignore",
    ...files.map((file) => file + ".rbxmx"),
  ]);
});

it("gives a new worktree the files that Studio loads and removes those of deleted assets", async () => {
  const { folder, call } = await setup();
  await saved(folder, { file: "knight" });
  const clip = await saved(folder, { file: "wave", kind: "animation" });
  expect(await Store.sync(folder)).toEqual([]);
  const draft = join(folder, "models", "knight.draft.json");
  const model = JSON.parse(await readFile(draft, "utf8"));
  expect(model.bones[0].name).toBe("HumanoidRootPart");
  expect(model.parts).toHaveLength(6);
  const sequence = join(folder, "animations", "wave.rbxmx");
  expect(Store.digest(await readFile(sequence))).toBe(clip.product);
  expect(await readFile(join(folder, "models", ".gitignore"), "utf8")).toContain("*.draft.json");
  expect(await readFile(join(folder, "animations", ".gitignore"), "utf8")).toContain("*.rbxmx");

  await writeFile(sequence, "stale");
  await Store.sync(folder);
  expect(Store.digest(await readFile(sequence))).toBe(clip.product);

  await call("art_delete", { file: "knight" });
  await call("art_delete", { file: "wave" });
  await expect(readFile(draft)).rejects.toThrow("ENOENT");
  await expect(readFile(sequence)).rejects.toThrow("ENOENT");
  expect(await readdir(join(folder, "art"))).toEqual([]);
});

it("removes the files of a replaced revision but keeps the model that a clip was made on", async () => {
  const { folder } = await setup();
  const first = await saved(folder, { file: "knight" });
  await saved(folder, { file: "wave", kind: "animation", model: first.source });
  const second = await saved(folder, { file: "knight" }, "2");
  await Store.prune(folder);
  const files = await readdir(join(folder, "art"));
  expect(files).toContain(first.source + ".blend");
  expect(files).toContain(second.product + ".fbx");
  expect(files).not.toContain(first.product + ".fbx");
  expect(files).not.toContain(first.sheet + ".png");
});

it("shows a revision, its state on Roblox and the built-in mannequins", async () => {
  const { folder } = await setup();
  const rev = await saved(folder, { file: "knight" });
  const state = async () => (await Effect.runPromise(list(folder)))[0];
  expect(await state()).not.toHaveProperty("roblox");
  const record = join(folder, "models", "knight.roblox.json");
  await Store.directory(folder, "models");
  await writeFile(record, JSON.stringify({ modelId: "456", sha256: Store.version(rev) }));
  expect(await state()).toMatchObject({ roblox: { id: "456", current: true } });
  await saved(folder, { file: "knight" }, "2");
  expect(await state()).toMatchObject({ roblox: { id: "456", current: false } });
  await expect(
    Effect.runPromise(open(folder, { file: "knight", sha256: Store.version(rev) })),
  ).rejects.toThrow("changed");
  const mannequin = await Effect.runPromise(open(folder, { file: "R6", sha256: "" }));
  expect(Buffer.from(mannequin, "base64")).toEqual(preview);
});

it.runIf(process.env.ROFOUNDRY_TEST_BLENDER === "1")(
  "builds, reopens and reviews a native player clip on an independently revised character",
  async () => {
    const { folder, call } = await setup();
    async function run(name: string, args: Record<string, unknown>) {
      const res = await call(name, args);
      expect(res.isError, JSON.stringify(res.structuredContent)).toBeFalsy();
      return res.structuredContent;
    }
    const file = "slash",
      model = "knight";
    await Promise.all(
      (
        [
          ["animation", file],
          ["model", model],
        ] as const
      ).map(async ([kind, slug]) => {
        await run("art_create", { kind, file: slug, preset: "R15" });
        await run("art_execute", {
          file: slug,
          loop: kind === "animation",
          script: await readFile(join(sdk, "examples/R15.py"), "utf8"),
        });
        await run("art_build", { file: slug });
      }),
    );
    const entries = async (where = folder) =>
      (await Effect.runPromise(list(where))).filter((row): row is ArtEntry => !isArtProblem(row));
    const [target, clip] = await entries();
    expect(clip?.file).toBe(file);
    const sequence = await readFile(join(folder, "animations", file + ".rbxmx"), "utf8");
    expect(sequence).toContain("KeyframeSequence");
    await run("art_execute", {
      file: model,
      sha256: target!.sha256,
      script: 'scene["revision"] = 2',
    });
    const [changed, same] = await entries();
    expect(same?.sha256).toBe(clip?.sha256);
    expect(changed?.sha256).not.toBe(target?.sha256);
    const restored = (await setup()).folder;
    await cp(join(folder, "art"), join(restored, "art"), { recursive: true });
    expect((await entries(restored))[1]?.sha256).toBe(clip?.sha256);
    const single = await Effect.runPromise(open(folder, { file, sha256: clip!.sha256 }));
    const imported = await Effect.runPromise(
      importAnimation(restored, "imported", Buffer.from(single, "base64")),
    );
    expect(imported).toBe("imported");
    const knightGlb = await Effect.runPromise(
      open(folder, { file: model, sha256: changed!.sha256 }),
    );
    await Effect.runPromise(
      importModel(restored, "another-knight", "R15", {
        mime: "model/gltf-binary",
        data: knightGlb,
      }),
    );
    const second = await Store.revision(await Store.directory(restored, "art"), "another-knight");
    expect(second.rig).toBe("R15");
    expect(second.imported).toBe(true);
    expect((await entries(restored)).find((row) => row.file === imported)?.loop).toBe(true);
    await run("art_create", { kind: "model", file: "prop", preset: "Static" });
    await run("art_execute", {
      file: "prop",
      script: await readFile(join(sdk, "examples/Static.py"), "utf8"),
    });
    const dir = await Store.directory(folder, "art");
    const prop = await Store.revision(dir, "prop");
    const fbx = await Store.blob(dir, prop.product, ".fbx");
    await Effect.runPromise(
      importModel(restored, "table", "Static", { mime: "model/fbx", data: fbx.toString("base64") }),
    );
    const original = await Store.blob(dir, prop.source, ".blend");
    await Store.atomic(dir, "prop.blend", original);
    await run("art_build", { file: "prop", edited: true, sha256: Store.version(prop) });
  },
  240000,
);

it.runIf(process.env.ROFOUNDRY_TEST_BLENDER === "1")(
  "pins custom skeletons and rejects changed rest frames",
  async () => {
    const { folder, call } = await setup();
    const script = await readFile(join(sdk, "examples/Custom.py"), "utf8");
    const model = "tail",
      file = "sweep",
      preset = "Custom";
    await call("art_create", { kind: "model", file: model, preset });
    const created = await call("art_execute", { file: model, script });
    expect(created.isError, JSON.stringify(created.structuredContent)).toBeFalsy();
    await call("art_create", { kind: "animation", file, preset, model });
    const clip = await call("art_execute", {
      file,
      script:
        script +
        '\ntween(rig, "Body", 1, 16, rotation=(15, 0, 0))\ntween(rig, "Body", 16, 31, rotation=(0, 0, 0))',
      loop: true,
    });
    expect(clip.isError, JSON.stringify(clip.structuredContent)).toBeFalsy();
    const dir = await Store.directory(folder, "art");
    const before = await Store.revision(dir, model);
    const motion = await Store.revision(dir, file);
    expect(motion.motion?.samples).toBe(61);
    expect(motion.motion?.stepDegrees.value).toBeGreaterThan(0);
    expect(motion.motion?.seamDegrees?.value).toBeLessThan(0.01);
    expect(motion.motion?.seamStuds?.value).toBeLessThan(0.001);
    expect(motion.rig).toMatch(/^Custom:/);
    expect(motion.model).toBe(before.source);
    const edited = await call("art_execute", {
      file: model,
      script: `use_rig(rig)
bpy.ops.object.mode_set(mode="EDIT")
rig.data.edit_bones["Tip"].head.x += 0.1
bpy.ops.object.mode_set(mode="OBJECT")`,
    });
    expect(edited.isError, JSON.stringify(edited.structuredContent)).toBeFalsy();
    const after = await Store.revision(dir, model);
    expect(after.rig).not.toBe(motion.rig);
    const rebound = await call("art_build", { file, model });
    expect(rebound.structuredContent.message).toContain("different rest frame");
    expect((await call("art_build", { file, rebuild: true })).isError).toBeFalsy();
  },
  180000,
);

it.runIf(process.env.ROFOUNDRY_TEST_BLENDER === "1")(
  "lets an agent look at a scene, continue it, start again and follow a corrected model",
  async () => {
    const { folder, call } = await setup();
    async function run(name: string, args: Record<string, unknown>) {
      const { isError, structuredContent } = await call(name, args);
      expect(isError, JSON.stringify(structuredContent)).toBeFalsy();
      return structuredContent;
    }
    await run("art_create", { kind: "model", file: "crate", preset: "Static" });
    await writeFile(
      join(folder, "crate.py"),
      'box("Crate", (4, 4, 4), mat=material("Wood", (0.4, 0.2, 0.1)))\nprint("made")',
    );
    const built = await run("art_execute", { file: "crate", path: "crate.py" });
    expect(built).toMatchObject({
      output: "made",
      scene: { count: 1, size: [4, 4, 4], objects: [{ name: "Crate", materials: ["Wood"] }] },
    });
    const probe = await run("art_inspect", {
      file: "crate",
      script: 'print(len(scene.objects)); box("Lid", (4, 4, 1), (0, 0, 3))',
    });
    expect(probe).toMatchObject({ output: "1", scene: { count: 2 } });
    expect(await run("art_inspect", { file: "crate" })).toMatchObject({
      sha256: built.sha256,
      scene: { count: 1 },
    });
    const fresh = await run("art_execute", {
      file: "crate",
      fresh: true,
      script: 'box("Barrel", (2, 2, 3))',
    });
    expect(fresh).toMatchObject({ scene: { objects: [{ name: "Barrel" }] } });

    const custom = await readFile(join(sdk, "examples/Custom.py"), "utf8");
    await run("art_create", { kind: "model", file: "tail", preset: "Custom" });
    await run("art_execute", { file: "tail", script: custom });
    await run("art_create", { kind: "animation", file: "wag", preset: "Custom", model: "tail" });
    const wag = await run("art_execute", {
      file: "wag",
      script:
        'pose(rig, "Body", rotation=(0, 0, 0), frame=1)\npose(rig, "Body", rotation=(0, 0, 30), frame=16)\nmarker("swing", 16)',
      priority: "Action2",
      loop: true,
    });
    expect(wag).toMatchObject({ priority: "Action2", markers: [{ name: "swing" }] });
    const sequence = await readFile(join(folder, "animations", "wag.rbxmx"), "utf8");
    expect(sequence).toContain("KeyframeMarker");
    await run("art_execute", { file: "tail", script: 'box("Hat", (1, 1, 1), (0, 0, 6))' });
    const listed = async () => (await run("art_list", {})).assets;
    expect(await listed()).toContainEqual(
      expect.objectContaining({ file: "wag", model: "tail", modelChanged: true }),
    );
    expect(await run("art_build", { file: "wag", model: "tail" })).not.toHaveProperty(
      "modelChanged",
    );
  },
  240_000,
);
