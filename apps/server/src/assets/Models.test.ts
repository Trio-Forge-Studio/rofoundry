import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractScript, scriptedModel } from "./Script.ts";
import { expect, it } from "vitest";

import type { BlenderJob } from "./Script.ts";
import { blenderModel, inspectModel } from "./Models.ts";
import { decodePng } from "./ImagePng.ts";

const input = {
  script: "import bpy\nbpy.ops.mesh.primitive_cube_add()",
  seed: 7,
} satisfies BlenderJob;

it("extracts a single script and limits UTF-8 bytes", () => {
  expect(extractScript("```python\nimport math\n```")).toBe("import math");
  for (const bad of ["", "é".repeat(32769), "```py\nx=1\n```\n```py\nx=2\n```"])
    expect(() => extractScript(bad)).toThrow("one Python script");
});

const blender = it.runIf(process.env.ROFOUNDRY_TEST_BLENDER === "1");

blender(
  "rejects unsafe scripts before running any code",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "blender-guard-"));
    const file = JSON.stringify(join(dir, "probe.blend"));
    try {
      await Array.fromAsync(
        [
          ["import os", "Forbidden import: os"],
          ["open(" + file + ', "w")', "Forbidden name: open"],
          ["import bpy\nbpy.ops.wm.save_as_mainfile(filepath=" + file + ")", "Forbidden name:"],
          ["().__class__", "Forbidden name: __class__"],
          ["from bpy import app", "Forbidden name: app"],
          ["__builtins__", "Forbidden name: __builtins__"],
          ["match 1:\n    case int(__class__=x): pass", "Forbidden name: __class__"],
        ] as const,
        async ([source, reason]) => {
          await expect(blenderModel({ seed: 7, script: source })).rejects.toThrow(reason);
          expect(await readdir(dir)).toEqual([]);
        },
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  90000,
);

blender(
  "builds an FBX and a small preview from an agent's own script, and draws the seed's details",
  async () => {
    const script = `import bpy, random
bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=random.uniform(0.3, 1), depth=2)
paint = bpy.data.materials.new("Teal")
paint.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 0.4, 0.4, 1)
bpy.context.object.data.materials.append(paint)`;
    const render = (seed: number) =>
      scriptedModel(
        { prompt: "A teal  crystal", seed },
        script,
        blenderModel,
        new AbortController().signal,
      );
    const [first, next] = [await render(7), await render(91)];
    expect(first).toMatchObject({ name: "A teal crystal", mime: "model/fbx", script });
    expect(first.model).toMatch(/^Blender 5\.3\.\d+ · thread agent$/);
    expect(first.bytes.toString("latin1", 0, 18)).toBe("Kaydara FBX Binary");
    const png = decodePng(Buffer.from(first.preview.split(",")[1]!, "base64"));
    expect(png).toMatchObject({ width: 192, height: 192 });
    expect(next.preview).not.toBe(first.preview);
  },
  90000,
);

blender(
  "requires actual mesh faces and counts triangles after modifiers",
  async () => {
    const render = (script: string) => blenderModel({ seed: 7, script: "import bpy\n" + script });
    await expect(render("pass")).rejects.toThrow("at least one visible mesh");
    await expect(
      render(
        'bpy.ops.mesh.primitive_cube_add()\nbpy.context.object.modifiers.new("Dense","SUBSURF").levels=6',
      ),
    ).rejects.toThrow("20000");
    await expect(
      render(
        "import random\nbpy.ops.mesh.primitive_cube_add(size=random.uniform(1,divmod(5,2)[0]))",
      ),
    ).resolves.toMatchObject({
      mime: "model/fbx",
      preview: expect.stringMatching(/^data:image\/png/),
    });
  },
  90000,
);

blender(
  "queues overlapping jobs and inspects the exported file, with flipped faces in pink",
  async () => {
    const cube = (flip: boolean) =>
      blenderModel({
        seed: 7,
        script: `import bpy
bpy.ops.mesh.primitive_cube_add(size=2)
cube = bpy.context.object
cube.name = "Lid"
paint = bpy.data.materials.new("Green")
paint.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 0.4, 0, 1)
cube.data.materials.append(paint)
${flip ? "cube.data.flip_normals()" : ""}`,
      });
    const cancelled = new AbortController();
    const waiting = blenderModel(input, cancelled.signal);
    const models = [cube(false), cube(true)];
    cancelled.abort();
    await expect(waiting).rejects.toThrow("Blender was cancelled.");
    const pink = async (model: Promise<{ bytes: Buffer }>) => {
      const { sheet, facts } = await inspectModel({
        mime: "model/fbx",
        data: (await model).bytes.toString("base64"),
      });
      expect(facts).toEqual({
        meshes: 1,
        triangles: 12,
        largestMesh: { name: "Lid", triangles: 12 },
        materials: 1,
        size: [2, 2, 2],
      });
      const { width, height, pixels } = decodePng(Buffer.from(sheet, "base64"))!;
      expect([width, height]).toEqual([770, 770]);
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i]! > 180 && pixels[i + 1]! < 120 && pixels[i + 2]! > 140) count++;
      return count / (width * height);
    };
    expect(await pink(models[0]!)).toBe(0);
    expect(await pink(models[1]!)).toBeGreaterThan(0.1);
  },
  120_000,
);
