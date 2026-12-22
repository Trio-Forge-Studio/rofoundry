// @vitest-environment happy-dom
import type { AnimationClip } from "@rofoundry/contracts";
import { Matrix4 } from "three";
import { expect, it, vi } from "vitest";
import { downloadAnimation } from "./export.ts";
import { animationXml } from "@rofoundry/contracts/motion";
import { createSampler } from "@rofoundry/contracts/motion";

const duration = 1.234567890123;
const r6: AnimationClip = {
  version: 1,
  name: "R6 Greeting",
  rig: "R6",
  duration,
  loop: false,
  tracks: [
    {
      joint: "Torso",
      keys: [
        { time: 0.2, rotation: [5, 15, 30], position: [1, 2, -3] },
        { time: 0.9, rotation: [-30, 45, 70], position: [4, -2, 1] },
      ],
    },
    {
      joint: "Right Arm",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 0.5, rotation: [15, 30, 50], position: [0.2, 0.4, -0.6] },
        { time: 0.9, rotation: [45, 20, -40], position: [-0.5, 0.75, 0.25] },
      ],
    },
  ],
};

const r15: AnimationClip = {
  ...r6,
  name: "R15 Greeting",
  rig: "R15",
  loop: true,
  tracks: [
    { joint: "LowerTorso", keys: r6.tracks[0]!.keys },
    { joint: "LeftHand", keys: r6.tracks[1]!.keys },
  ],
};

const r6Parents = {
  HumanoidRootPart: null,
  Torso: "HumanoidRootPart",
  Head: "Torso",
  "Left Arm": "Torso",
  "Right Arm": "Torso",
  "Left Leg": "Torso",
  "Right Leg": "Torso",
};

const r15Parents = {
  HumanoidRootPart: null,
  LowerTorso: "HumanoidRootPart",
  UpperTorso: "LowerTorso",
  Head: "UpperTorso",
  LeftUpperArm: "UpperTorso",
  LeftLowerArm: "LeftUpperArm",
  LeftHand: "LeftLowerArm",
  RightUpperArm: "UpperTorso",
  RightLowerArm: "RightUpperArm",
  RightHand: "RightLowerArm",
  LeftUpperLeg: "LowerTorso",
  LeftLowerLeg: "LeftUpperLeg",
  LeftFoot: "LeftLowerLeg",
  RightUpperLeg: "LowerTorso",
  RightLowerLeg: "RightUpperLeg",
  RightFoot: "RightLowerLeg",
};

function property(item: Element, name: string): Element | null {
  return item.querySelector(`:scope > Properties > [name="${name}"]`);
}

function parseModel(xml: string): Element {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  expect(document.querySelector("parsererror")).toBeNull();
  expect(document.documentElement.tagName).toBe("roblox");
  expect(document.documentElement.getAttribute("version")).toBe("4");
  expect(document.documentElement.children).toHaveLength(1);
  const sequence = document.querySelector('roblox > Item[class="KeyframeSequence"]');
  if (!sequence) throw new Error("Missing KeyframeSequence");
  return sequence;
}

function readCFrame(cframe: Element | null): Matrix4 {
  if (!cframe) return new Matrix4();
  expect(cframe.tagName).toBe("CoordinateFrame");
  expect(cframe.children).toHaveLength(12);
  const component = (tag: string) => {
    const value = cframe.querySelector(tag)?.textContent;
    expect(value).toBeTruthy();
    return Number(value);
  };
  return new Matrix4().set(
    component("R00"),
    component("R01"),
    component("R02"),
    component("X"),
    component("R10"),
    component("R11"),
    component("R12"),
    component("Y"),
    component("R20"),
    component("R21"),
    component("R22"),
    component("Z"),
    0,
    0,
    0,
    1,
  );
}

it.each([
  { clip: r6, parents: r6Parents },
  { clip: r15, parents: r15Parents },
])(
  "writes a complete $clip.rig KeyframeSequence with sampled motor transforms",
  ({ clip, parents }) => {
    const sequence = parseModel(animationXml(clip));
    expect(property(sequence, "Name")?.textContent).toBe(clip.name);
    expect(property(sequence, "Loop")?.textContent).toBe(String(clip.loop));
    const frames = [...sequence.querySelectorAll(":scope > Item")];
    const times = frames.map((frame) => Number(property(frame, "Time")?.textContent));
    expect(times).toEqual([0, 0.2, 0.5, 0.9, duration]);

    const sample = createSampler(clip);
    const animated = new Set(clip.tracks.map(({ joint }) => joint));
    for (const [frameIndex, frame] of frames.entries()) {
      expect(frame.getAttribute("class")).toBe("Keyframe");
      const expected = sample(times[frameIndex]!);
      const poses = [...frame.querySelectorAll("Item")];
      expect(poses).toHaveLength(Object.keys(parents).length);
      expect(frame.querySelectorAll(":scope > Item")).toHaveLength(1);

      const actualParents = Object.fromEntries(
        poses.map((pose) => {
          expect(pose.getAttribute("class")).toBe("Pose");
          const name = property(pose, "Name")?.textContent;
          const parent =
            pose.parentElement === frame
              ? null
              : property(pose.parentElement!, "Name")?.textContent;
          return [name, parent];
        }),
      );
      expect(actualParents).toEqual(parents);

      const byName = new Map(poses.map((pose) => [property(pose, "Name")?.textContent, pose]));
      const root = byName.get("HumanoidRootPart")!;
      expect(property(root, "CFrame")).not.toBeNull();
      expect(readCFrame(property(root, "CFrame")).elements).toEqual(new Matrix4().elements);
      for (const [joint, { motor }] of expected) {
        const pose = byName.get(joint)!;
        const cframe = property(pose, "CFrame");
        if (animated.has(joint)) {
          expect(cframe).not.toBeNull();
          expect(property(pose, "EasingStyle")?.textContent).toBe("0");
        } else {
          expect(cframe).toBeNull();
        }
        readCFrame(cframe).elements.forEach((value, index) => {
          expect(value).toBeCloseTo(motor.elements[index]!, 9);
        });
      }
    }
  },
);

it("keeps clip names as XML text and replaces invalid XML characters", () => {
  const text = "Élan 🐦 & \"<Item class='Script'>]]>\r\n\t";
  const name = text + "\0\u000b\ufffe\ud800";
  const xml = animationXml({ ...r6, name });
  const sequence = parseModel(xml);
  expect(property(sequence, "Name")?.textContent).toBe(text + "����");
  expect(sequence.querySelector('Item[class="Script"]')).toBeNull();
  expect(xml).not.toContain("\0");
});

it.each([
  ["../Take: one?.", "Take- one.rbxmx"],
  ["COM¹", "_COM¹.rbxmx"],
  ["💫/><", "animation.rbxmx"],
])("downloads %s with a safe filename and releases the URL", async (name, filename) => {
  vi.useFakeTimers();
  const href = "blob:https://example.test/animation";
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue(href);
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    const clip = { ...r6, name };
    downloadAnimation(clip);
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0]).toMatchObject({ href, download: filename });
    expect(create).toHaveBeenCalledTimes(1);
    const blob = create.mock.calls[0]![0];
    if (!(blob instanceof Blob)) throw new Error("Missing download Blob");
    expect(blob.type).toBe("application/xml;charset=utf-8");
    expect(await blob.text()).toBe(animationXml(clip));
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(href);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
