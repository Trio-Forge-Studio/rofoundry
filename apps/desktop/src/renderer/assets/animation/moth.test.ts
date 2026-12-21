import { decodeRig } from "@rofoundry/contracts";
import { Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";
import { moth } from "./moth.ts";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { createSampler, partFrame, type SampledBone } from "@rofoundry/contracts/motion";

const wingNames = ["LeftForewing", "RightForewing", "LeftHindwing", "RightHindwing"] as const;
const drift = moth.clips[0]!;
const salute = moth.clips[1]!;

function wingCenters(pose: ReadonlyMap<string, SampledBone>) {
  return wingNames.map((name) => {
    const wing = moth.joints.find((joint) => joint.name === name)!;
    const spot = wing.parts
      .filter(({ shape }) => shape === "Cylinder")
      .reduce((largest, part) => (part.size[1] > largest.size[1] ? part : largest));
    return new Vector3(...spot.position).applyMatrix4(pose.get(name)!.world);
  });
}

it("round-trips through the project rig decoder with a flying default and a separate one-shot", () => {
  const json = JSON.stringify(moth);
  expect(decodeRig(json)).toEqual(JSON.parse(json));
  expect(new TextEncoder().encode(json).byteLength).toBeLessThan(256 * 1024);
  expect(drift).toMatchObject({ loop: true });
  expect(salute).toMatchObject({ loop: false });
  expect(
    moth.clips.reduce(
      (total, clip) => total + clip.tracks.reduce((count, track) => count + track.keys.length, 0),
      0,
    ),
  ).toBeLessThanOrEqual(2048);
});

it.each(moth.clips)("$name has bounded, strictly ordered keys that cover the duration", (clip) => {
  const jointNames = new Set(moth.joints.map(({ name }) => name));
  expect(clip.duration).toBeGreaterThanOrEqual(0.1);
  expect(clip.duration).toBeLessThanOrEqual(30);
  expect(new Set(clip.tracks.map(({ joint }) => joint)).size).toBe(clip.tracks.length);
  for (const { joint, keys } of clip.tracks) {
    expect(jointNames.has(joint)).toBe(true);
    expect(keys[0]?.time).toBe(0);
    expect(keys.at(-1)?.time).toBe(clip.duration);
    expect(keys.length).toBeLessThanOrEqual(256);
    for (let index = 1; index < keys.length; index += 1) {
      expect(keys[index]!.time).toBeGreaterThan(keys[index - 1]!.time);
    }
  }
});

it("closes the flight loop in world space even after seeking backward", () => {
  const sample = createSampler(rigPlayback(moth, drift));
  const openingPose = sample(0);
  const endPose = sample(drift.duration);
  const seekBack = sample(0);
  for (const { name } of moth.joints) {
    expect(endPose.get(name)!.world.elements).toEqual(openingPose.get(name)!.world.elements);
    expect(seekBack.get(name)!.world.elements).toEqual(openingPose.get(name)!.world.elements);
  }
});

it("keeps all four patterned wing faces legible from the front three-quarter view during flight", () => {
  const sample = createSampler(rigPlayback(moth, drift));
  const view = new Vector3(0.43, 0.26, -1).normalize();
  const up = new Vector3(0, 1, 0).addScaledVector(view, -view.y).normalize();
  for (let frame = 0; frame <= 24; frame += 1) {
    const time = (frame / 24) * drift.duration;
    const pose = sample(time);
    for (const name of wingNames) {
      const face = new Vector3(0, 0, -1).transformDirection(pose.get(name)!.world);
      expect(face.dot(view), name).toBeGreaterThan(0.55);
    }
    const [leftFore, rightFore, leftHind, rightHind] = wingCenters(pose);
    expect(leftFore!.sub(leftHind!).dot(up)).toBeGreaterThan(1.35);
    expect(rightFore!.sub(rightHind!).dot(up)).toBeGreaterThan(1.35);
  }
});

it("flies with a vertical body drift, wingbeats, and independent follow-through", () => {
  const sample = createSampler(rigPlayback(moth, drift));
  const frames = Array.from({ length: 25 }, (_, frame) => sample((frame / 24) * drift.duration));
  const heights = frames.map((pose) => pose.get("Thorax")!.pivot.y);
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.4);
  for (const [joint, minimum] of [
    ["LeftForewing", 0.55],
    ["RightHindwing", 0.44],
    ["Lantern", 0.23],
    ["LeftAntennaFan", 0.25],
    ["RightForelegTarsus", 0.32],
  ] as const) {
    const opening = new Quaternion().setFromRotationMatrix(frames[0]!.get(joint)!.motor);
    const angles = frames.map((pose) =>
      opening.angleTo(new Quaternion().setFromRotationMatrix(pose.get(joint)!.motor)),
    );
    expect(Math.max(...angles), joint).toBeGreaterThan(minimum);
  }
});

it("draws the forewings aft for the salute and reopens into the bind pose", () => {
  const sample = createSampler(rigPlayback(moth, salute));
  const bind = createSampler(rigPlayback(moth));
  const [leftOpen, rightOpen] = wingCenters(sample(0));
  const [leftFolded, rightFolded] = wingCenters(sample(0.75));
  expect(rightFolded!.x - leftFolded!.x).toBeLessThan((rightOpen!.x - leftOpen!.x) * 0.65);
  expect(leftFolded!.z - leftOpen!.z).toBeGreaterThan(2);
  expect(rightFolded!.z - rightOpen!.z).toBeGreaterThan(2);
  expect(wingCenters(sample(salute.duration))).toEqual(wingCenters(bind(0)));
});

it.each(moth.clips)("$name keeps the whole moth above the floor", (clip) => {
  const sample = createSampler(rigPlayback(moth, clip));
  let clearance = Infinity;
  for (let frame = 0; frame <= 36; frame += 1) {
    const pose = sample((frame / 36) * clip.duration);
    for (const { name, parts } of moth.joints) {
      for (const part of parts) {
        const world = pose.get(name)!.world.clone().multiply(partFrame(part));
        const [width, height, depth] = part.size;
        const center = world.elements[13];
        const halfHeight =
          (Math.abs(world.elements[1]) * width +
            Math.abs(world.elements[5]) * height +
            Math.abs(world.elements[9]) * depth) /
          2;
        clearance = Math.min(clearance, center - halfHeight);
      }
    }
  }
  expect(clearance).toBeGreaterThan(0.2);
});
