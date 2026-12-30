import { localBuild } from "../art/Blender.ts";
import { expect, it } from "vitest";

import { inspectModel } from "./Models.ts";
import { decodePng } from "./ImagePng.ts";

const input = {
  script: "import bpy\nbpy.ops.mesh.primitive_cube_add()",
  seed: 7,
};

function blenderModel(job: typeof input, signal = new AbortController().signal) {
  return localBuild(
    { ...job, preset: "Static", kind: "model", name: "Static test", loop: false },
    signal,
  );
}

const blender = it.runIf(process.env.ROFOUNDRY_TEST_BLENDER === "1");

blender(
  "builds an FBX and a small preview from an agent's own script, and draws the seed's details",
  async () => {
    const script = `import bpy, random
bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=random.uniform(0.3, 1), depth=2)
paint = bpy.data.materials.new("Teal")
paint.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 0.4, 0.4, 1)
bpy.context.object.data.materials.append(paint)`;
    const render = (seed: number) => blenderModel({ script, seed });
    const [first, next] = [await render(7), await render(91)];
    expect(Buffer.from(first.product, "base64").toString("latin1", 0, 18)).toBe(
      "Kaydara FBX Binary",
    );
    const png = decodePng(Buffer.from(first.sheet, "base64"));
    expect(png?.width).toBeGreaterThan(0);
    expect(next.sheet).not.toBe(first.sheet);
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
      facts: expect.objectContaining({ rig: "Static" }),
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
    const pink = async (model: Promise<{ product: string }>) => {
      const { sheet, facts } = await inspectModel({
        mime: "model/fbx",
        data: (await model).product,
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
