import { decodeAnimation, decodeRig, Hub } from "@rofoundry/contracts";
import * as Context from "effect/Context";
import { Rpc } from "effect/rpc";
import * as Schema from "effect/Schema";
import { assert, expect, it } from "vitest";

const root = "HumanoidRootPart";
const part = { shape: "Block", size: [2, 0.4, 2], position: [0, 0.2, 0], color: "#25a653" };
const base = { name: "Base", parent: root, offset: [0, 0, 0], parts: [part] };
const lamp = { name: "Lamp", parent: "Base", offset: [0, 0.4, 0], parts: [] };
const key = (time: number) => ({ time, rotation: [0, 0, 0] });
const track = { joint: "Lamp", keys: [key(0), key(2)] };
const clip = { name: "Pulse", duration: 2, loop: true, tracks: [track] };
const rig = {
  version: 1,
  name: "Beacon <&> 💡",
  rootHeight: 0,
  joints: [base, lamp],
  clips: [clip],
};
const decode = (value: unknown) => decodeRig(JSON.stringify(value));

it("preserves bind poses, pivots without parts, and optional part and key fields", () => {
  const model = {
    ...rig,
    joints: [
      base,
      lamp,
      {
        ...lamp,
        name: "Shell",
        parent: "Lamp",
        parts: [
          { ...part, shape: "Ball", size: [1, 1, 1] },
          {
            ...part,
            shape: "Cylinder",
            size: [2, 1, 1],
            rotation: [0, -3600, 3600],
            material: "Neon",
          },
        ],
      },
    ],
    clips: [
      clip,
      {
        ...clip,
        name: "Lift",
        loop: false,
        tracks: [{ ...track, keys: [{ ...key(1), position: [-100, 0, 100] }] }],
      },
    ],
  };
  expect(decode(model)).toEqual(model);
  expect(decode({ ...model, clips: [] }).clips).toEqual([]);
});

it.each([
  [{ version: 2 }, '["version"]'],
  [{ name: " \t\n" }, '["name"]'],
  [{ name: "a".repeat(81) }, '["name"]'],
  [{ name: "bad\u0000" }, '["name"]'],
  [{ name: "\ud800" }, '["name"]'],
  [{ rootHeight: -0.01 }, '["rootHeight"]'],
  [{ rootHeight: 100.01 }, '["rootHeight"]'],
  [{ joints: [] }, '["joints"]'],
  [{ joints: [{ ...base, parts: [] }, lamp] }, "at least one part"],
  [{ clips: [{ ...clip, name: "\ufffe" }] }, '["clips"][0]["name"]'],
])("rejects a malformed model field %#", (overrides, issue) => {
  expect(() => decode({ ...rig, ...overrides })).toThrow(issue);
});

it.each([
  [{ name: "4pivot" }, '["name"]'],
  [{ name: "Café" }, '["name"]'],
  [{ name: "A".repeat(41) }, '["name"]'],
  [{ name: "A\n" }, '["name"]'],
  [{ name: "Base" }, "Duplicate joint name"],
  [{ name: root }, "is reserved"],
  [{ parent: "Unlisted" }, '["parent"]'],
  [{ parent: "Lamp" }, '["parent"]'],
  [{ offset: [-100.01, 0, 0] }, '["offset"][0]'],
  [{ offset: [0, 0] }, '["offset"]'],
])("rejects an invalid joint %#", (overrides, issue) => {
  expect(() => decode({ ...rig, joints: [base, { ...lamp, ...overrides }] })).toThrow(issue);
});

it("rejects forward references even when all named pivots exist", () => {
  expect(() => decode({ ...rig, joints: [lamp, base] })).toThrow('["joints"][0]["parent"]');
});

it.each([
  [{ shape: "Wedge" }, '["shape"]'],
  [{ shape: "Ball", size: [1, 1, 2] }, "Ball diameters"],
  [{ shape: "Cylinder", size: [1, 2, 1] }, "Cylinder diameters"],
  [{ size: [0.049, 1, 1] }, '["size"][0]'],
  [{ size: [1, 100.01, 1] }, '["size"][1]'],
  [{ size: [1, 1, 1, 1] }, '["size"][3]'],
  [{ position: [0, 0, 100.01] }, '["position"][2]'],
  [{ rotation: [-3600.01, 0, 0] }, '["rotation"][0]'],
  [{ rotation: null }, '["rotation"]'],
  [{ material: "Glass" }, '["material"]'],
  [{ color: "#abc" }, '["color"]'],
  [{ color: "#12345678" }, '["color"]'],
])("rejects an invalid part %#", (overrides, issue) => {
  const joints = [{ ...base, parts: [{ ...part, ...overrides }] }, lamp];
  expect(() => decode({ ...rig, joints })).toThrow(issue);
});

it.each([
  [{ duration: 0.099 }, '["duration"]'],
  [{ duration: 30.001 }, '["duration"]'],
  [{ loop: "true" }, '["loop"]'],
  [{ tracks: [] }, '["tracks"]'],
  [{ tracks: [track, track] }, '["tracks"][1]["joint"]'],
  [{ tracks: [{ ...track, joint: root }] }, '["tracks"][0]["joint"]'],
  [{ tracks: [{ ...track, joint: "Missing" }] }, '["tracks"][0]["joint"]'],
  [{ tracks: [{ ...track, keys: [] }] }, '["tracks"][0]["keys"]'],
  [{ tracks: [{ ...track, keys: [key(0), key(0)] }] }, '["keys"][1]["time"]'],
  [{ tracks: [{ ...track, keys: [key(1), key(0)] }] }, '["keys"][1]["time"]'],
  [{ tracks: [{ ...track, keys: [key(2.01)] }] }, '["keys"][0]["time"]'],
  [{ tracks: [{ ...track, keys: [key(-0.01)] }] }, '["keys"][0]["time"]'],
  [{ tracks: [{ ...track, keys: [{ ...key(0), rotation: [3601, 0, 0] }] }] }, '["rotation"][0]'],
  [{ tracks: [{ ...track, keys: [{ ...key(0), position: [0, -101, 0] }] }] }, '["position"][1]'],
])("rejects an invalid motion %#", (overrides, issue) => {
  expect(() => decode({ ...rig, clips: [{ ...clip, ...overrides }] })).toThrow(issue);
});

it("rejects duplicate motion names even if the motions differ", () => {
  expect(() => decode({ ...rig, clips: [clip, { ...clip, loop: false }] })).toThrow(
    '["clips"][1]["name"]',
  );
});

it("enforces the joint, part, clip, and per-clip track count limits inclusively", () => {
  const joints = Array.from({ length: 48 }, (_, index) => ({
    ...base,
    name: `Pivot_${index}`,
    parts: Array.from({ length: 4 }, () => part),
  }));
  const tracks = joints.map(({ name }) => ({ joint: name, keys: [key(0)] }));
  const clips = Array.from({ length: 12 }, (_, index) => ({
    ...clip,
    duration: 0.1,
    name: `Pulse ${index}`,
    tracks,
  }));
  const model = { ...rig, joints, clips, rootHeight: 100 };
  expect(decode(model)).toEqual(model);
  expect(() => decode({ ...model, joints: [...joints, lamp] })).toThrow('["joints"]');
  expect(() => decode({ ...model, clips: [...clips, clip] })).toThrow('["clips"]');
  expect(() => decode({ ...model, clips: [{ ...clip, tracks: [...tracks, track] }] })).toThrow(
    '["clips"][0]["tracks"]',
  );
  const parts = Array.from({ length: 192 }, () => part);
  expect(decode({ ...rig, joints: [{ ...base, parts }, lamp] }).joints[0]?.parts).toHaveLength(192);
  expect(() =>
    decode({
      ...rig,
      joints: [
        { ...base, parts },
        { ...lamp, parts: [part] },
      ],
    }),
  ).toThrow('["joints"][1]["parts"]');
});

it("enforces the key budgets per track and across multiple motions", () => {
  const keys = Array.from({ length: 256 }, (_, index) => key(index / 255));
  const clips = Array.from({ length: 8 }, (_, index) => ({
    ...clip,
    name: `Pulse ${index}`,
    tracks: [{ ...track, keys }],
  }));
  const model = { ...rig, clips };
  expect(decode(model)).toEqual(model);
  expect(() =>
    decode({ ...model, clips: [...clips, { ...clip, tracks: [{ ...track, keys: [key(0)] }] }] }),
  ).toThrow('["clips"][8]["tracks"][0]["keys"]');
  const longTrack = { ...track, keys: [...keys, key(2)] };
  expect(() => decode({ ...rig, clips: [{ ...clip, tracks: [longTrack] }] })).toThrow(
    '["clips"][0]["tracks"][0]["keys"]',
  );
});

it("rejects malformed JSON, nonfinite JSON numbers, and unknown fields at every object level", () => {
  expect(() => decodeRig("{")).toThrow();
  expect(() =>
    decodeRig(JSON.stringify(rig).replace('"rootHeight":0', '"rootHeight":1e999')),
  ).toThrow('["rootHeight"]');
  const extra = { unsupported: true };
  const documents = [
    { ...rig, ...extra },
    { ...rig, joints: [{ ...base, ...extra }] },
    { ...rig, joints: [{ ...base, parts: [{ ...part, ...extra }] }] },
    { ...rig, clips: [{ ...clip, ...extra }] },
    { ...rig, clips: [{ ...clip, tracks: [{ ...track, ...extra }] }] },
    { ...rig, clips: [{ ...clip, tracks: [{ ...track, keys: [{ ...key(0), ...extra }] }] }] },
  ];
  for (const document of documents) expect(() => decode(document)).toThrow('["unsupported"]');
});

it("uses the same strict model validation when encoding and decoding listRigs", () => {
  const rpc = Hub.requests.get("listRigs");
  assert(rpc);
  const codec = Schema.toCodecJson(rpc.successSchema);
  const options = Context.get(rpc.annotations, Rpc.ParseOptions);
  const decodeReply = Schema.decodeUnknownSync(codec, options);
  const encodeReply = Schema.encodeUnknownSync(codec, options);
  const errorEntry = { file: "invalid--slug.rig.json", error: "Invalid filename" };
  const reply = [{ file: "beacon.rig.json", model: rig }, errorEntry];
  expect(decodeReply(encodeReply(reply))).toEqual(reply);
  const model = { ...rig, joints: [base, { ...lamp, parent: "Missing" }] };
  const invalid = [{ file: "beacon.rig.json", model }];
  const extra = [{ file: "beacon.rig.json", model: { ...rig, unsupported: true } }];
  const both = [{ file: "beacon.rig.json", model: rig, error: "Bad revision" }];
  const full = Array.from({ length: 32 }, (_, index) => ({
    ...errorEntry,
    file: `invalid--slug-${index}.rig.json`,
  }));
  expect(decodeReply(encodeReply(full))).toEqual(full);
  for (const parse of [decodeReply, encodeReply]) {
    expect(() => parse(invalid)).toThrow('["joints"][1]["parent"]');
    expect(() => parse(extra)).toThrow('["model"]["unsupported"]');
    expect(() => parse(both)).toThrow('["error"]');
    expect(() => parse([...full, errorEntry])).toThrow();
  }
});

it("keeps R6 and R15 animations tied to their original joint vocabularies", () => {
  const animation = { version: 1, ...clip };
  for (const avatarRig of ["R6", "R15"]) {
    const valid = { ...animation, rig: avatarRig, tracks: [{ ...track, joint: "Head" }] };
    expect(decodeAnimation(JSON.stringify(valid))).toEqual(valid);
    expect(() => decodeAnimation(JSON.stringify({ ...animation, rig: avatarRig }))).toThrow(
      '["joint"]',
    );
    expect(() => decodeAnimation(JSON.stringify({ ...valid, name: "" }))).toThrow('["name"]');
    const invalidKey = { ...key(0), position: [0, -101, 0] };
    const invalid = { ...valid, tracks: [{ joint: "Head", keys: [invalidKey] }] };
    expect(() => decodeAnimation(JSON.stringify(invalid))).toThrow('["position"][1]');
  }
});
