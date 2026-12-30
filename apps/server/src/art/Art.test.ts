import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile, cp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { it, expect, onTestFinished, vi } from "vitest";
import { accept, tools, list, preview, importModel, importAnimation } from "./Art.ts";
import { sdk } from "./Blender.ts";
import * as Store from "./Store.ts";

async function setup() {
  const folder = await mkdtemp(join(tmpdir(), "rf-art-test-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const workspace = {
    folder,
    threadId: ThreadId.make(randomUUID()),
    projectId: ProjectId.make(randomUUID()),
  };
  const available = tools(() => Effect.succeed(workspace));
  async function call(name: string, args: Record<string, unknown>) {
    const tool = available.find((t) => t.name === name)!;
    return Effect.runPromise(tool.run(workspace, args));
  }
  return { folder, workspace, call };
}

it("isolates drafts and rejects invalid slugs, rigs and stale approvals", async () => {
  const { folder, call, workspace } = await setup();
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
  const dir = await Store.directory(folder, "art");
  const data = Buffer.from("sample").toString("base64");
  const rev = await Store.save(
    dir,
    { ...start, rig: "R6", name: file, loop: false },
    {
      facts: { rig: "R6", duration: 1, joints: ["Torso"] },
      source: data,
      preview: data,
      product: data,
      sheet: data,
    },
  );
  await Store.atomic(dir, file + ".json", JSON.stringify(rev));
  const sha256 = Store.version(rev);
  const input = {
    ...workspace,
    file,
    sha256,
    creatorId: "123",
    creatorType: "user" as const,
    apiKey: "test",
  };
  const upload = vi.fn(async () => "456");
  await expect(Effect.runPromise(accept(folder, folder, input, upload))).rejects.toThrow("Submit");
  expect((await call("art_submit", { file })).isError).toBe(true);
  expect((await call("art_submit", { file, sha256 })).isError).toBeFalsy();
  await expect(
    Effect.runPromise(accept(folder, folder, { ...input, sha256: "a".repeat(64) }, upload)),
  ).rejects.toThrow("changed");
  await Store.atomic(dir, "hero.json", JSON.stringify({ ...rev, file: "hero", kind: "model" }));
  await expect(
    Effect.runPromise(
      accept(folder, folder, { ...input, companion: { file: "hero", sha256 } }, upload),
    ),
  ).rejects.toThrow("changed");
  expect(upload).not.toHaveBeenCalled();
  const receipt = await Effect.runPromise(
    accept(folder, folder, { ...input, contribute: true }, upload),
  );
  expect(receipt.contribution?.sha256).toBe(rev.preview);
  expect(
    JSON.parse(await readFile(join(folder, "animations", file + ".roblox.json"), "utf8")),
  ).toEqual({ sha256, animationId: "456" });
  expect(
    (await Effect.runPromise(list(folder))).find((item) => item.file === file)?.roblox?.current,
  ).toBe(true);
  await writeFile(join(dir.path, rev.product + ".rbxmx"), "changed");
  await expect(Effect.runPromise(accept(folder, folder, input, upload))).rejects.toThrow(
    "modified",
  );
  expect(upload).toHaveBeenCalledTimes(1);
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
        const built = await run("art_build", { file: slug });
        await run("art_submit", { file: slug, sha256: built?.sha256 });
      }),
    );
    const [target, clip] = await Effect.runPromise(list(folder));
    expect(target?.submitted).toBe(true);
    expect(clip?.file).toBe(file);
    const args = { file, sha256: clip!.sha256, model, modelSha256: target!.sha256 };
    const combined = await Effect.runPromise(preview(folder, args));
    expect(Buffer.from(combined, "base64").toString("ascii", 0, 4)).toBe("glTF");
    const sequence = await readFile(join(folder, "animations", file + ".rbxmx"), "utf8");
    expect(sequence).toContain("KeyframeSequence");
    await run("art_execute", {
      file: model,
      sha256: target!.sha256,
      script: 'scene["revision"] = 2',
    });
    await expect(Effect.runPromise(preview(folder, args))).rejects.toThrow("changed");
    const [changed, same] = await Effect.runPromise(list(folder));
    expect(same?.sha256).toBe(clip?.sha256);
    expect(changed?.sha256).not.toBe(target?.sha256);
    expect(changed?.submitted).toBe(false);
    const restored = (await setup()).folder;
    await cp(join(folder, "art"), join(restored, "art"), { recursive: true });
    expect((await Effect.runPromise(list(restored)))[1]?.sha256).toBe(clip?.sha256);
    const single = await Effect.runPromise(preview(folder, { file, sha256: clip!.sha256 }));
    const imported = await Effect.runPromise(
      importAnimation(restored, "imported", Buffer.from(single, "base64")),
    );
    expect(imported).toBe("imported");
    const knightGlb = await Effect.runPromise(
      preview(folder, { file: model, sha256: changed!.sha256 }),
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
    expect(
      (await Effect.runPromise(list(restored))).find((row) => row.file === imported)?.loop,
    ).toBe(true);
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
    await expect(
      Effect.runPromise(
        preview(folder, {
          file,
          model,
          sha256: Store.version(motion),
          modelSha256: Store.version(after),
        }),
      ),
    ).rejects.toThrow("matching skeleton");
    expect((await call("art_build", { file, rebuild: true })).isError).toBeFalsy();
  },
  180000,
);
