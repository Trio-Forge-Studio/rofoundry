import { decodeRig } from "@rofoundry/contracts";
import { expect, it } from "vitest";
import { guardian } from "./guardian.ts";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { createSampler, partFrame, type SampledBone } from "@rofoundry/contracts/motion";

const feet = ["LeftFoot", "RightFoot"] as const;
const fists = ["LeftFist", "RightFist"] as const;

function bottom(pose: ReadonlyMap<string, SampledBone>, joint: string) {
  const { world } = pose.get(joint)!;
  const { parts } = guardian.joints.find(({ name }) => name === joint)!;
  return Math.min(
    ...parts.map((part) => {
      const { elements } = world.clone().multiply(partFrame(part));
      const [width, height, depth] = part.size;
      const halfHeight =
        (Math.abs(elements[1]) * width +
          Math.abs(elements[5]) * height +
          Math.abs(elements[9]) * depth) /
        2;
      return elements[13] - halfHeight;
    }),
  );
}

it("decodes both authored motions with unique, ordered tracks and valid endpoints", () => {
  const json = JSON.stringify(guardian);
  const model = decodeRig(json);
  const joints = new Set(model.joints.map(({ name }) => name));
  expect(model).toEqual(JSON.parse(json));
  expect(model.clips.map(({ name, loop, duration }) => [name, loop, duration])).toEqual([
    ["Ember Drift", true, 4.8],
    ["Ground Slam", false, 3.6],
  ]);
  for (const clip of model.clips) {
    const targets = new Set<string>();
    for (const { joint, keys } of clip.tracks) {
      expect(joints.has(joint)).toBe(true);
      expect(targets.has(joint)).toBe(false);
      targets.add(joint);
      expect(keys[0]?.time).toBe(0);
      expect(keys.at(-1)?.time).toBe(clip.duration);
      for (let index = 1; index < keys.length; index++) {
        expect(keys[index]!.time).toBeGreaterThan(keys[index - 1]!.time);
      }
    }
  }
});

it("loops the airborne idle with independent body, pauldron and core motion", () => {
  const idle = guardian.clips[0]!;
  const sample = createSampler(rigPlayback(guardian, idle));
  const start = sample(0);
  expect(sample(idle.duration)).toEqual(start);

  const peak = sample(1.2);
  const trough = sample(3.6);
  expect(peak.get("Pelvis")!.pivot.y - trough.get("Pelvis")!.pivot.y).toBeGreaterThan(0.5);
  for (const pauldron of ["LeftPauldron", "RightPauldron"]) {
    expect(peak.get(pauldron)!.motor).not.toEqual(trough.get(pauldron)!.motor);
  }
  expect(peak.get("Core")!.motor).not.toEqual(trough.get("Core")!.motor);
  for (let frame = 0; frame <= 96; frame++) {
    const pose = sample((frame / 96) * idle.duration);
    for (const foot of feet) expect(bottom(pose, foot)).toBeGreaterThan(0.35);
  }
});

it("plants the feet, chambers overhead, strikes with both fists and returns to the hover", () => {
  const idle = guardian.clips[0]!;
  const slam = guardian.clips[1]!;
  const sample = createSampler(rigPlayback(guardian, slam));
  const hover = createSampler(rigPlayback(guardian, idle))(0);
  expect(sample(0)).toEqual(hover);
  expect(sample(slam.duration)).toEqual(hover);

  const chamber = sample(1.29);
  for (const fist of fists) {
    expect(chamber.get(fist)!.pivot.y).toBeGreaterThan(chamber.get("Head")!.pivot.y + 1);
    expect(bottom(sample(1.42), fist)).toBeGreaterThan(1.5);
  }

  const plant = sample(0.51);
  for (let frame = 0; frame <= 104; frame++) {
    const pose = sample(0.51 + frame * 0.02);
    for (const foot of feet) {
      expect(pose.get(foot)!.pivot.distanceTo(plant.get(foot)!.pivot)).toBeLessThan(0.012);
      expect(Math.abs(bottom(pose, foot))).toBeLessThan(0.012);
    }
  }

  for (const time of [1.54, 1.6, 1.65]) {
    const pose = sample(time);
    for (const fist of fists) {
      expect(bottom(pose, fist)).toBeCloseTo(0, 2);
      expect(pose.get(fist)!.pivot.z).toBeLessThan(-1.25);
    }
  }
  for (let frame = 0; frame <= 180; frame++) {
    const time = (frame / 180) * slam.duration;
    const pose = sample(time);
    for (const joint of [...fists, ...feet]) {
      expect(bottom(pose, joint), `${joint} at ${time.toFixed(2)}s`).toBeGreaterThan(-0.02);
    }
  }
});
