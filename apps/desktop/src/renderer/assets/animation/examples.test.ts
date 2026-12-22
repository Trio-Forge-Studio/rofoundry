import { animationParts, decodeAnimation } from "@rofoundry/contracts";
import { Vector3 } from "three";
import { expect, it } from "vitest";
import { animationExamples } from "./examples.ts";
import { createSampler, skeleton } from "@rofoundry/contracts/motion";

it("offers original full-body motion on both rigs and opens on a looping R15 clip", () => {
  expect(animationExamples.length).toBeGreaterThanOrEqual(4);
  expect(animationExamples.length).toBeLessThanOrEqual(5);
  expect(new Set(animationExamples.map(({ name }) => name)).size).toBe(animationExamples.length);
  for (const rig of ["R15", "R6"] as const) {
    expect(animationExamples.filter((clip) => clip.rig === rig).length).toBeGreaterThanOrEqual(2);
  }
  expect(animationExamples[0]).toMatchObject({ rig: "R15", loop: true });
});

it.each(animationExamples)(
  "$name decodes and keeps every track within the clip bounds",
  (example) => {
    const clip = decodeAnimation(JSON.stringify(example));
    expect(clip).toEqual(example);
    expect(clip.duration).toBeGreaterThanOrEqual(0.1);
    expect(clip.duration).toBeLessThanOrEqual(30);
    expect(new Set(clip.tracks.map(({ joint }) => joint))).toEqual(
      new Set(animationParts[clip.rig]),
    );
    expect(clip.tracks.reduce((total, { keys }) => total + keys.length, 0)).toBeLessThanOrEqual(
      2048,
    );

    const body = clip.rig === "R15" ? "LowerTorso" : "Torso";
    for (const { joint, keys } of clip.tracks) {
      expect(keys.length).toBeGreaterThan(2);
      expect(keys.length).toBeLessThanOrEqual(256);
      let previousTime = -1;
      for (const { time, rotation, position } of keys) {
        expect(time).toBeGreaterThan(previousTime);
        expect(time).toBeGreaterThanOrEqual(0);
        expect(time).toBeLessThanOrEqual(clip.duration);
        expect(Math.max(...rotation.map(Math.abs))).toBeLessThanOrEqual(180);
        if (joint === body) {
          expect(position?.every((axis) => Math.abs(axis) <= 2)).toBe(true);
        } else {
          expect(position).toBeUndefined();
        }
        previousTime = time;
      }
    }
  },
);

it.each(animationExamples)("$name matches its full pose at the loop seam", (example) => {
  const { duration, loop, tracks } = decodeAnimation(JSON.stringify(example));
  expect(loop).toBe(true);
  for (const { keys } of tracks) {
    expect(keys[0]?.time).toBe(0);
    expect(keys.at(-1)).toEqual({ ...keys[0], time: duration });
    expect(
      keys.some(({ rotation }) =>
        rotation.some((angle, axis) => angle !== keys[0]?.rotation[axis]),
      ),
    ).toBe(true);
  }
});

it.each(animationExamples)("$name keeps its sampled soles clear of the stage", (clip) => {
  const sample = createSampler(clip);
  const left = clip.rig === "R15" ? "LeftFoot" : "Left Leg";
  const right = clip.rig === "R15" ? "RightFoot" : "Right Leg";
  const feet = skeleton(clip.rig).filter(({ joint }) => joint === left || joint === right);
  let lowest = Infinity;
  let highest = 0;
  for (let frame = 0; frame <= 120; frame++) {
    const pose = sample((frame / 120) * clip.duration);
    const heights = feet.flatMap(({ joint, size }) => {
      const { world } = pose.get(joint)!;
      return [
        new Vector3(-size.x / 2, -size.y / 2, -size.z / 2),
        new Vector3(-size.x / 2, -size.y / 2, size.z / 2),
        new Vector3(size.x / 2, -size.y / 2, -size.z / 2),
        new Vector3(size.x / 2, -size.y / 2, size.z / 2),
      ].map((corner) => corner.applyMatrix4(world).y);
    });
    const clearance = Math.min(...heights);
    lowest = Math.min(lowest, clearance);
    highest = Math.max(highest, clearance);
  }
  expect(lowest).toBeGreaterThan(-0.04);
  if (clip.name === "Victory Hop") {
    expect(highest).toBeGreaterThan(0.7);
  } else {
    expect(highest).toBeLessThan(0.06);
  }
});

it("keeps the support foot in place during the opening balance", () => {
  const sample = createSampler(animationExamples[0]!);
  const supportAtStart = sample(0).get("RightFoot")!.pivot;
  for (let frame = 1; frame <= 48; frame++) {
    const support = sample(frame / 30).get("RightFoot")!.pivot;
    expect(support.distanceTo(supportAtStart)).toBeLessThan(0.04);
  }
  const chamber = sample(0.98);
  expect(chamber.get("LeftFoot")!.pivot.y - chamber.get("RightFoot")!.pivot.y).toBeGreaterThan(0.6);
});
