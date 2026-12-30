import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sdk } from "./Blender.ts";
import { studioModel } from "./Glb.ts";

/** Reads what the Studio loader reads: the vertices and the corners of each triangle. */
function decode({ mesh, rigged }: { mesh: string; rigged: boolean }) {
  const data = Buffer.from(mesh, "base64");
  const count = (slot: number) => data.readUInt32LE(slot * 4);
  const [vertices, normals, uvs, colors, triangles] = [
    count(0),
    count(1),
    count(2),
    count(3),
    count(4),
  ];
  const stride = rigged ? 28 : 12;
  const rows = Array.from({ length: vertices }, (_, row) => {
    const at = 20 + row * stride;
    return {
      position: [0, 4, 8].map((offset) => data.readFloatLE(at + offset)),
      bone: rigged ? data.readUInt16LE(at + 12) : -1,
    };
  });
  const corners = 20 + vertices * stride + normals * 12 + uvs * 8 + colors * 3;
  expect(data.length).toBe(corners + triangles * 24);
  const extent = (pick: (...values: number[]) => number) =>
    [0, 1, 2].map((axis) => pick(...rows.map(({ position }) => position[axis]!)));
  return { rows, triangles, low: extent(Math.min), high: extent(Math.max) };
}

it("gives Studio the skeleton and the skinned parts of a character in studs", () => {
  const { bones, parts } = studioModel(readFileSync(join(sdk, "presets/R6.glb")));
  const names = bones.map((bone) => bone.name);
  expect(names[0]).toBe("HumanoidRootPart");
  expect(names).toContain("Right Arm");
  bones.forEach((bone, index) => expect(bone.parent).toBeLessThan(index));

  const torso = decode(parts.find((part) => part.name.includes("Torso"))!);
  expect(torso.triangles).toBeGreaterThanOrEqual(12);
  expect(torso.high[0]! - torso.low[0]!).toBeCloseTo(2, 1);
  expect(torso.high[1]! - torso.low[1]!).toBeCloseTo(2, 1);
  expect(torso.high[2]! - torso.low[2]!).toBeCloseTo(1, 1);
  expect(new Set(torso.rows.map((row) => names[row.bone]))).toEqual(new Set(["Torso"]));
});

it("rejects data that is not a GLB", () => {
  expect(() => studioModel(Buffer.alloc(64))).toThrow("Not a GLB");
});
