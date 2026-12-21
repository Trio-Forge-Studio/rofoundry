import { animationParts, decodeAnimation, type AnimationClip } from "@rofoundry/contracts";
import { expect, it } from "vitest";

const greeting = {
  version: 1,
  name: "Greeting",
  rig: "R15",
  duration: 1.2,
  loop: false,
  tracks: [
    {
      joint: "RightUpperArm",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 0.4, rotation: [20, 0, 115] },
        { time: 0.8, rotation: [20, 0, 115] },
        { time: 1.2, rotation: [0, 0, 0] },
      ],
    },
  ],
} as const satisfies AnimationClip;

const hop = {
  version: 1,
  name: "Hop",
  rig: "R6",
  duration: 0.1,
  loop: true,
  tracks: [
    {
      joint: "Torso",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 0.05, rotation: [-3600, 0, 3600], position: [-100, 1, 100] },
        { time: 0.1, rotation: [0, 0, 0], position: [0, 0, 0] },
      ],
    },
    { joint: "Right Leg", keys: [{ time: 0.07, rotation: [10, 0, 0] }] },
  ],
} as const satisfies AnimationClip;

const arm = greeting.tracks[0];
const rest = arm.keys[0];

function decode(clip: unknown) {
  return decodeAnimation(JSON.stringify(clip));
}

function withKeys(keys: readonly unknown[]) {
  return { ...greeting, tracks: [{ ...arm, keys }] };
}

function keysAt256Hz(count: number) {
  return Array.from({ length: count }, (_, index) => ({ ...rest, time: index / 256 }));
}

it.each([hop, greeting])("accepts the $rig example with its exact authored poses", (clip) => {
  expect(decode(clip)).toStrictEqual(clip);
});

it.each(["R6", "R15"] as const)("accepts all %s joints in one clip", (rig) => {
  const clip = {
    ...greeting,
    rig,
    name: "A".repeat(80),
    duration: 30,
    tracks: animationParts[rig].map((joint) => ({ joint, keys: [{ ...rest, time: 30 }] })),
  };
  expect(decode(clip)).toStrictEqual(clip);
});

it.each([
  { clip: { ...greeting, rig: "R6" }, joint: "RightUpperArm" },
  { clip: { ...hop, rig: "R15" }, joint: "Torso" },
])("locates $joint when it does not belong to $clip.rig", ({ clip, joint }) => {
  const decodeClip = () => decode(clip);
  expect(decodeClip).toThrow(`${joint} does not exist on ${clip.rig}`);
  expect(decodeClip).toThrow('["tracks"][0]["joint"]');
});

it.each([hop, greeting])("locates the duplicate track on $rig", (clip) => {
  const track = clip.tracks[0];
  const decodeClip = () => decode({ ...clip, tracks: [track, track] });
  expect(decodeClip).toThrow(`Duplicate animation track for ${track.joint}`);
  expect(decodeClip).toThrow('["tracks"][1]["joint"]');
});

it.each(["HumanoidRootPart", "Right Arm Motor", "rightUpperArm"])(
  "rejects %s as a joint name",
  (joint) => {
    expect(() => decode({ ...greeting, tracks: [{ ...arm, joint }] })).toThrow(
      '["tracks"][0]["joint"]',
    );
  },
);

it.each([
  { field: "version", value: 2 },
  { field: "rig", value: "R7" },
  { field: "loop", value: "false" },
  { field: "name", value: " \t\n" },
  { field: "name", value: "A".repeat(81) },
  { field: "duration", value: 0.099 },
  { field: "duration", value: 30.001 },
  { field: "tracks", value: [] },
])("rejects an invalid $field", ({ field, value }) => {
  expect(() => decode({ ...greeting, [field]: value })).toThrow(`["${field}"]`);
});

it("keeps Unicode and escapable XML characters in the decoded name", () => {
  const name = "Élan 🚀 & <Hop>\t\n\r";
  expect(decode({ ...greeting, name }).name).toBe(name);
});

it.each([
  { character: "NUL", value: "\0" },
  { character: "a lone surrogate", value: String.fromCharCode(0xd800) },
])("rejects $character in a name so Studio export can preserve it", ({ value }) => {
  const decodeClip = () => decode({ ...greeting, name: `Hop${value}` });
  expect(decodeClip).toThrow(/XML 1\.0/);
  expect(decodeClip).toThrow('["name"]');
});

it.each([
  { track: null, path: '["tracks"][0]' },
  { track: { keys: [rest] }, path: '["tracks"][0]["joint"]' },
  { track: { joint: arm.joint }, path: '["tracks"][0]["keys"]' },
])("locates a malformed track at $path", ({ track, path }) => {
  expect(() => decode({ ...greeting, tracks: [track] })).toThrow(path);
});

it.each([
  { key: { time: 0 }, path: '["rotation"]' },
  { key: { ...rest, time: -0.01 }, path: '["time"]' },
  { key: { ...rest, rotation: [0, 0] }, path: '["rotation"][2]' },
  { key: { ...rest, rotation: [0, 0, 0, 0] }, path: '["rotation"][3]' },
  { key: { ...rest, rotation: [0, "0", 0] }, path: '["rotation"][1]' },
  { key: { ...rest, rotation: [3601, 0, 0] }, path: '["rotation"][0]' },
  { key: { ...rest, position: null }, path: '["position"]' },
  { key: { ...rest, position: [0, -101, 0] }, path: '["position"][1]' },
])("locates a malformed key at $path", ({ key, path }) => {
  expect(() => decode(withKeys([key]))).toThrow(`["tracks"][0]["keys"][0]${path}`);
});

it.each([
  { clip: { ...greeting, interpolation: "linear" }, path: '["interpolation"]' },
  {
    clip: { ...greeting, tracks: [{ ...arm, easing: "linear" }] },
    path: '["tracks"][0]["easing"]',
  },
  { clip: withKeys([{ ...rest, scale: [1, 1, 1] }]), path: '["tracks"][0]["keys"][0]["scale"]' },
])("locates an unknown field at $path", ({ clip, path }) => {
  const decodeClip = () => decode(clip);
  expect(decodeClip).toThrow("Expected no excess property");
  expect(decodeClip).toThrow(path);
});

it.each([0.4, 0.3, 1.201])("locates the time %s after a key at 0.4", (time) => {
  const decodeClip = () => decode(withKeys([arm.keys[1], { ...rest, time }]));
  expect(decodeClip).toThrow(
    "RightUpperArm key times must increase strictly within the clip duration",
  );
  expect(decodeClip).toThrow('["tracks"][0]["keys"][1]["time"]');
});

it.each([
  { clip: { ...greeting, duration: "overflow" }, path: '["duration"]' },
  { clip: withKeys([{ ...rest, time: "overflow" }]), path: '["tracks"][0]["keys"][0]["time"]' },
  {
    clip: withKeys([{ ...rest, rotation: [0, "overflow", 0] }]),
    path: '["tracks"][0]["keys"][0]["rotation"][1]',
  },
  {
    clip: withKeys([{ ...rest, position: [0, 0, "overflow"] }]),
    path: '["tracks"][0]["keys"][0]["position"][2]',
  },
])("rejects numbers that overflow at $path", ({ clip, path }) => {
  const json = JSON.stringify(clip);
  for (const number of ["1e309", "-1e309"]) {
    const decodeClip = () => decodeAnimation(json.replace('"overflow"', number));
    expect(decodeClip).toThrow(/finite/i);
    expect(decodeClip).toThrow(path);
  }
});

it("reports invalid JSON for a NaN literal", () => {
  const source = JSON.stringify(greeting).replace('"duration":1.2', '"duration":NaN');
  expect(() => decodeAnimation(source)).toThrow(/JSON|unexpected token/i);
});

it.each([hop, greeting])("enforces 1–256 keys per track on $rig", (clip) => {
  const track = clip.tracks[0];
  const decodeWithCount = (count: number) =>
    decode({ ...clip, duration: 1.2, tracks: [{ ...track, keys: keysAt256Hz(count) }] });

  expect(decodeWithCount(256).tracks[0]?.keys).toHaveLength(256);
  expect(() => decodeWithCount(0)).toThrow('["tracks"][0]["keys"]');
  expect(() => decodeWithCount(257)).toThrow(/256[\s\S]*\["tracks"\]\[0\]\["keys"\]/);
});

it("allows 2,048 total keys and locates a clip that exceeds the budget", () => {
  const tracks = animationParts.R15.slice(0, 8).map((joint) => ({ joint, keys: keysAt256Hz(256) }));
  expect(decode({ ...greeting, tracks }).tracks).toStrictEqual(tracks);

  const overBudget = { ...greeting, tracks: [...tracks, { joint: "RightHand", keys: [rest] }] };
  expect(() => decode(overBudget)).toThrow('Animation exceeds 2048 keys\n  at ["tracks"]');
});
