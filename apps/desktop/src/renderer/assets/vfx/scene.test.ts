import { decodeVfx, exampleVfx, vfxGuideExample } from "@rofoundry/contracts";
import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { layerMesh, visibleParticles } from "./geometry.ts";
import { effectBounds, thumbnailFrame } from "./scene.ts";

const particles = exampleVfx.layers.find((l) => l.kind === "particles")!;
const beam = exampleVfx.layers.find((l) => l.kind === "beam")!;
const point = {
  position: [0, 0, 0],
  color: "#ffff00",
  opacity: 0.25,
  size: 2,
  rotation: 0,
} as const;

it("captures a short burst even when it ends before the middle of its layer", () => {
  const frame = thumbnailFrame({
    ...exampleVfx,
    layers: [{ ...particles, start: 2, end: 3, burst: 2, rate: 0, lifetime: [0.02, 0.02] }],
  });
  expect(frame[0]).toHaveLength(2);
});

it("accepts both the agent guide and bundled demo through the strict file decoder", () => {
  for (const effect of [exampleVfx, vfxGuideExample]) {
    const decoded = decodeVfx(JSON.stringify(effect));
    expect(decoded).toEqual(effect);
    const bounds = effectBounds(decoded);
    expect(bounds.containsPoint(new Vector3(0, 1.8, 0))).toBe(true);
    expect(bounds.min.y).toBeLessThanOrEqual(0);
  }
});

it("rejects malformed, ambiguous or over-budget effects with actionable errors", () => {
  const read = (...layers: unknown[]) => decodeVfx(JSON.stringify({ ...exampleVfx, layers }));
  expect(() => read({ ...particles, source: "script" })).toThrow(/source/);
  expect(() => read(beam, beam)).toThrow(/Duplicate/);
  expect(() => read({ ...beam, end: 8 })).toThrow(/duration/);
  expect(() => read({ ...particles, lifetime: [2, 1] })).toThrow(/lifetime/);
  expect(() => read({ ...particles, direction: [0, 0, 0] })).toThrow(/direction/);
  expect(() =>
    read({
      ...particles,
      transparency: [
        [0, 0],
        [0, 1],
        [1, 1],
      ],
    }),
  ).toThrow(/transparency/);
  expect(() =>
    read({ ...particles, burst: 4096, rate: 0 }, { ...particles, name: "Overflow" }),
  ).toThrow(/4096/);
});

it("turns particle quads with the camera at the same playback instant and clears stale draws", () => {
  const layer = layerMesh(particles);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 4);
  layer.update([point, point], camera);
  const { geometry } = layer.mesh;
  const corner = () => new Vector3().fromBufferAttribute(geometry.getAttribute("position"), 0);
  expect(geometry.drawRange.count).toBe(12);
  expect(corner().toArray()).toEqual([-1, -1, 0]);
  expect(geometry.getAttribute("tint").getW(0)).toBeCloseTo(0.25);
  camera.position.set(4, 0, 0);
  camera.lookAt(0, 0, 0);
  layer.update([point], camera);
  expect(geometry.drawRange.count).toBe(6);
  expect(corner().x).toBeCloseTo(0);
  expect(corner().z).toBeCloseTo(1);
  layer.update([], camera);
  expect(layer.mesh.visible).toBe(false);
  layer.dispose();
});

it("tapers camera-facing ribbon ends to the full sampled widths in studs", () => {
  const layer = layerMesh(beam);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 4);
  layer.update([point, { ...point, position: [0, 3, 0], size: 0.6 }], camera);
  const positions = layer.mesh.geometry.getAttribute("position");
  const widthAt = (i: number) => Math.abs(positions.getX(i) - positions.getX(i + 1));
  expect(widthAt(0)).toBeCloseTo(2);
  expect(widthAt(2)).toBeCloseTo(0.6);
  layer.dispose();
});

it("sorts particles far to near and caps large projected bursts across layers", () => {
  const camera = new PerspectiveCamera();
  camera.position.z = 4;
  const near = { ...point, position: [0, 0, 1] as const };
  const budget = { screens: 12, limited: false };
  expect(visibleParticles([near, point], camera, budget)).toEqual([point, near]);
  const burst = Array.from({ length: 4096 }, () => ({ ...point, size: 256 }));
  expect(visibleParticles(burst, camera, budget).length).toBeLessThan(12);
  expect(budget.limited).toBe(true);
  expect(visibleParticles(burst, camera, budget)).toHaveLength(0);
});

it("keeps ribbon edges continuous when a trail reverses", () => {
  const layer = layerMesh(beam);
  const camera = new PerspectiveCamera();
  camera.position.z = 4;
  layer.update([point, { ...point, position: [0, 3, 0] }, point], camera);
  const positions = layer.mesh.geometry.getAttribute("position");
  expect([0, 2, 4].map((i) => positions.getX(i))).toEqual([-1, -1, -1]);
  layer.dispose();
});
