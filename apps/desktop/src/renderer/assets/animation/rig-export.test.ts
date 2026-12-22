// @vitest-environment happy-dom
import type { RigModel } from "@rofoundry/contracts";
import { Matrix4 } from "three";
import { expect, it, vi } from "vitest";
import { downloadRig } from "./export.ts";
import { rigXml } from "@rofoundry/contracts/motion";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { createSampler, partFrame } from "@rofoundry/contracts/motion";

const root = "HumanoidRootPart";
const rig: RigModel = {
  version: 1,
  name: 'Beacon & <Rig> "Élan"',
  rootHeight: 3.25,
  joints: [
    {
      name: "Base",
      parent: root,
      offset: [0.25, 0.5, -0.75],
      parts: [{ shape: "Block", size: [2, 0.4, 3], position: [1, 0.2, 0], color: "#253653" }],
    },
    { name: "Hinge", parent: "Base", offset: [0, 0.6, 1], parts: [] },
    {
      name: "Lamp",
      parent: "Hinge",
      offset: [0.5, 0.7, -0.3],
      parts: [
        {
          shape: "Ball",
          size: [1, 1, 1],
          position: [0, 0.5, 0],
          color: "#39ECCD",
          material: "Neon",
        },
        {
          shape: "Cylinder",
          size: [1.5, 0.5, 0.5],
          position: [-0.75, 0.2, 0.5],
          rotation: [30, 45, -60],
          color: "#0000FF",
          material: "Metal",
        },
      ],
    },
    {
      name: "Platform",
      parent: root,
      offset: [-1, -0.2, 1],
      parts: [
        {
          shape: "Block",
          size: [1, 2, 3],
          position: [0, 0, 0],
          color: "#102030",
          material: "Slate",
        },
        {
          shape: "Block",
          size: [2, 1, 3],
          position: [0, 0, 2],
          color: "#A1B2C3",
          material: "Wood",
        },
      ],
    },
  ],
  clips: [
    {
      name: "Sweep <left> & 'right'",
      duration: 1.25,
      loop: true,
      tracks: [
        {
          joint: "Base",
          keys: [
            { time: 0.2, position: [0, 1, -2], rotation: [15, 20, -30] },
            { time: 0.8, position: [2, 0, 0.5], rotation: [-28, 90, 45] },
          ],
        },
        {
          joint: "Lamp",
          keys: [
            { time: 0, rotation: [10, 30, -85] },
            { time: 0.6, position: [1, -1, 1], rotation: [-30, 60, 170] },
          ],
        },
      ],
    },
    {
      name: "Lift",
      duration: 2,
      loop: false,
      tracks: [
        { joint: "Hinge", keys: [{ time: 0.75, position: [0, 3, 0], rotation: [0, 0, 90] }] },
      ],
    },
  ],
};

function parse(xml: string): Element {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  expect(doc.documentElement.tagName).toBe("roblox");
  expect(doc.documentElement.getAttribute("version")).toBe("4");
  expect(doc.querySelectorAll("roblox > Item")).toHaveLength(1);
  return doc.querySelector('roblox > Item[class="Model"]')!;
}

function property(item: Element, name: string): Element | null {
  return item.querySelector(`:scope > Properties > [name="${name}"]`);
}

function value(item: Element, name: string): string {
  return property(item, name)!.textContent;
}

function readFrame(item: Element, name: string): Matrix4 {
  const frame = property(item, name)!;
  expect(frame.tagName).toBe("CoordinateFrame");
  const read = (tag: string) => Number(frame.querySelector(tag)!.textContent);
  return new Matrix4().set(
    read("R00"),
    read("R01"),
    read("R02"),
    read("X"),
    read("R10"),
    read("R11"),
    read("R12"),
    read("Y"),
    read("R20"),
    read("R21"),
    read("R22"),
    read("Z"),
    0,
    0,
    0,
    1,
  );
}

function expectFrame(actual: Matrix4, expected: Matrix4): void {
  for (const [index, component] of actual.elements.entries()) {
    expect(component).toBeCloseTo(expected.elements[index]!, 9);
  }
}

function connect(model: Element) {
  const items = [model, ...model.querySelectorAll("Item")];
  const ids = items.map((item) => item.getAttribute("referent"));
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(items.length);
  const byId = new Map(items.map((item) => [item.getAttribute("referent"), item]));
  for (const ref of model.querySelectorAll("Ref")) {
    expect(byId.get(ref.textContent)?.getAttribute("class")).toBe("Part");
  }

  const rootPart = byId.get(value(model, "PrimaryPart"))!;
  const byChild = new Map(
    [...model.querySelectorAll('Item[class="Motor6D"], Item[class="Weld"]')].map((joint) => [
      byId.get(value(joint, "Part1")),
      joint,
    ]),
  );
  function solve(part: Element, poseFrames: ReadonlyMap<string, Matrix4> = new Map()): Matrix4 {
    if (part === rootPart) return readFrame(part, "CFrame");
    const joint = byChild.get(part)!;
    const transform = poseFrames.get(value(part, "Name")) ?? new Matrix4();
    return solve(byId.get(value(joint, "Part0"))!, poseFrames)
      .multiply(readFrame(joint, "C0"))
      .multiply(transform)
      .multiply(readFrame(joint, "C1").invert());
  }
  return { rootPart, byChild, byId, solve };
}

it("exports a data-only model with correctly placed parts and internally connected joints", () => {
  const model = parse(rigXml(rig));
  expect(value(model, "Name")).toBe(rig.name);
  expect(
    model.querySelector('Item[class="AnimationController"] > Item[class="Animator"]'),
  ).not.toBeNull();
  expect(
    new Set([...model.querySelectorAll("Item")].map((item) => item.getAttribute("class"))),
  ).toEqual(
    new Set([
      "Part",
      "Motor6D",
      "Weld",
      "AnimationController",
      "Animator",
      "Folder",
      "KeyframeSequence",
      "Keyframe",
      "Pose",
    ]),
  );
  expect(model.querySelector("Content, ContentId, ProtectedString, External")).toBeNull();

  const { rootPart, byChild, byId, solve } = connect(model);
  expect(value(rootPart, "Name")).toBe(root);
  expect(value(rootPart, "Anchored")).toBe("true");
  expect(value(rootPart, "Transparency")).toBe("1");
  expectFrame(readFrame(rootPart, "CFrame"), new Matrix4().makeTranslation(0, rig.rootHeight, 0));

  const parts = [...model.querySelectorAll('Item[class="Part"]')];
  expect(parts).toHaveLength(10);
  expect(model.querySelectorAll('Item[class="Motor6D"]')).toHaveLength(rig.joints.length);
  expect(model.querySelectorAll('Item[class="Weld"]')).toHaveLength(5);
  const pivots = new Map(parts.map((part) => [value(part, "Name"), part]));
  for (const part of parts) {
    expect(value(part, "CanCollide")).toBe("false");
    expect(value(part, "Anchored")).toBe(String(part === rootPart));
    expectFrame(readFrame(part, "CFrame"), solve(part));
  }

  const bind = createSampler(rigPlayback(rig))(0);
  for (const joint of rig.joints) {
    const pivot = pivots.get(joint.name)!;
    expect(value(pivot, "Transparency")).toBe("1");
    const motor = byChild.get(pivot)!;
    expect(motor.getAttribute("class")).toBe("Motor6D");
    expect(byId.get(value(motor, "Part0"))).toBe(pivots.get(joint.parent));
    expectFrame(readFrame(motor, "C0"), new Matrix4().makeTranslation(...joint.offset));
    expectFrame(readFrame(motor, "C1"), new Matrix4());
    expectFrame(solve(pivot), bind.get(joint.name)!.world);

    const geometry = [...pivot.querySelectorAll(':scope > Item[class="Part"]')];
    expect(geometry).toHaveLength(joint.parts.length);
    for (const [index, part] of joint.parts.entries()) {
      const instance = geometry[index]!;
      const weld = byChild.get(instance)!;
      expect(weld.getAttribute("class")).toBe("Weld");
      expect(byId.get(value(weld, "Part0"))).toBe(pivot);
      expectFrame(readFrame(weld, "C0"), partFrame(part));
      expectFrame(readFrame(weld, "C1"), new Matrix4());
      expectFrame(solve(instance), bind.get(joint.name)!.world.clone().multiply(partFrame(part)));
      expect(value(instance, "Transparency")).toBe("0");
      const size = property(instance, "size")!;
      expect([...size.children].map((component) => Number(component.textContent))).toEqual(
        part.size,
      );
    }
  }

  const geometry = parts.filter((part) => value(part, "Transparency") === "0");
  expect(geometry.map((part) => Number(value(part, "shape")))).toEqual([1, 0, 2, 1, 1]);
  expect(geometry.map((part) => Number(value(part, "Material")))).toEqual([
    272, 288, 1088, 800, 512,
  ]);
  expect(geometry.map((part) => Number(value(part, "Color3uint8")))).toEqual([
    0xff253653, 0xff39eccd, 0xff0000ff, 0xff102030, 0xffa1b2c3,
  ]);
});

it("exports every motion and reproduces the sampled articulated model at each exported key", () => {
  const model = parse(rigXml(rig));
  const { solve } = connect(model);
  const sequences = [...model.querySelectorAll('Item[class="KeyframeSequence"]')];
  expect(sequences).toHaveLength(rig.clips.length);
  const pivots = new Map(
    [...model.querySelectorAll('Item[class="Part"]')].map((part) => [value(part, "Name"), part]),
  );
  for (const [index, clip] of rig.clips.entries()) {
    const sequence = sequences[index]!;
    expect(value(sequence, "Name")).toBe(clip.name);
    expect(value(sequence, "Loop")).toBe(String(clip.loop));
    const frames = [...sequence.querySelectorAll(':scope > Item[class="Keyframe"]')];
    expect(frames.map((frame) => Number(value(frame, "Time")))).toEqual(
      index === 0 ? [0, 0.2, 0.6, 0.8, 1.25] : [0, 0.75, 2],
    );

    const sample = createSampler(rigPlayback(rig, clip));
    for (const frame of frames) {
      const poses = [...frame.querySelectorAll('Item[class="Pose"]')];
      expect(poses.map((pose) => value(pose, "Name"))).toEqual([
        root,
        "Base",
        "Hinge",
        "Lamp",
        "Platform",
      ]);
      expect(poses[0]!.parentElement).toBe(frame);
      expectFrame(readFrame(poses[0]!, "CFrame"), new Matrix4());
      const sampled = sample(Number(value(frame, "Time")));
      const transforms = new Map<string, Matrix4>();
      for (const [jointIndex, joint] of rig.joints.entries()) {
        const pose = poses[jointIndex + 1]!;
        expect(value(pose.parentElement!, "Name")).toBe(joint.parent);
        const tracked = clip.tracks.some(({ joint: name }) => name === joint.name);
        const motor = tracked ? readFrame(pose, "CFrame") : new Matrix4();
        if (tracked) expect(value(pose, "EasingStyle")).toBe("0");
        else expect(property(pose, "CFrame")).toBeNull();
        expectFrame(motor, sampled.get(joint.name)!.motor);
        transforms.set(joint.name, motor);
      }
      for (const joint of rig.joints) {
        const pivot = pivots.get(joint.name)!;
        const world = sampled.get(joint.name)!.world;
        expectFrame(solve(pivot, transforms), world);
        const geometry = [...pivot.querySelectorAll(':scope > Item[class="Part"]')];
        for (const [partIndex, part] of joint.parts.entries()) {
          expectFrame(
            solve(geometry[partIndex]!, transforms),
            world.clone().multiply(partFrame(part)),
          );
        }
      }
    }
  }
});

it("downloads the complete bind-pose model even without motions", async () => {
  vi.useFakeTimers();
  const href = "blob:https://example.test/rig";
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue(href);
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    const model = { ...rig, name: "COM1", clips: [] };
    downloadRig(model);
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0]).toMatchObject({ href, download: "_COM1.rbxmx" });
    const blob = create.mock.calls[0]![0];
    if (!(blob instanceof Blob)) throw new Error("Missing download Blob");
    expect(blob.type).toBe("application/xml;charset=utf-8");
    const xml = await blob.text();
    expect(xml).toBe(rigXml(model));
    expect(parse(xml).querySelector('Item[class="KeyframeSequence"]')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(href);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
