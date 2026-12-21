import type { AnimationClip, RigModel, RigPart } from "@rofoundry/contracts";
import { Matrix4 } from "three";
import { type PlaybackClip, rigPlayback } from "./playback.ts";
import { createSampler, partFrame, skeleton } from "./skeleton.ts";

const root = "HumanoidRootPart";

function xmlText(value: string): string {
  return value
    .replaceAll(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "�")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replaceAll("\r", "&#13;");
}

// Roblox stores rotation by row. Three.js Matrix4 elements are column-major.
const cframeComponents = Object.entries({
  X: 12,
  Y: 13,
  Z: 14,
  R00: 0,
  R01: 4,
  R02: 8,
  R10: 1,
  R11: 5,
  R12: 9,
  R20: 2,
  R21: 6,
  R22: 10,
});

function nameProperty(name: string): string {
  return `<string name="Name">${xmlText(name)}</string>`;
}

function coordinateFrame(matrix: Matrix4, name = "CFrame"): string {
  const components = cframeComponents.map(
    ([tag, index]) => `<${tag}>${matrix.elements[index]}</${tag}>`,
  );
  return `<CoordinateFrame name="${name}">${components.join("")}</CoordinateFrame>`;
}

const identity = new Matrix4();
const rootFrame = coordinateFrame(identity);
const linear = '<token name="EasingStyle">0</token>';

function xmlWriter() {
  let nextId = 0;
  const referent = () => `RBX${nextId++}`;

  function item(className: string, properties: string, children = "", id = referent()): string {
    return `<Item class="${className}" referent="${id}"><Properties>${properties}</Properties>${children}</Item>`;
  }

  return { referent, item };
}

function xmlDocument(item: string, metadata = ""): string {
  return `<?xml version="1.0" encoding="utf-8"?>\n<roblox version="4">\n${metadata}${item}\n</roblox>\n`;
}

function keyframeSequence(clip: PlaybackClip, item: ReturnType<typeof xmlWriter>["item"]): string {
  const children = new Map<string, string[]>();
  const hierarchy =
    clip.rig === "Custom"
      ? clip.model.joints.map(({ name, parent }) => ({ joint: name, parent }))
      : skeleton(clip.rig);
  for (const { joint, parent } of hierarchy) {
    const siblings = children.get(parent) ?? [];
    siblings.push(joint);
    children.set(parent, siblings);
  }

  const times = new Set([0, clip.duration]);
  const animated = new Set<string>();
  for (const { joint, keys } of clip.tracks) {
    animated.add(joint);
    for (const { time } of keys) times.add(time);
  }

  const sample = createSampler(clip);
  function writePose(name: string, poses: ReturnType<typeof sample>): string {
    let properties = nameProperty(name);
    if (name === root) {
      properties += rootFrame;
    } else if (animated.has(name)) {
      properties += coordinateFrame(poses.get(name)!.motor) + linear;
    }
    // Untracked joints use Roblox's identity CFrame and linear easing defaults.
    const subposes = (children.get(name) ?? []).map((joint) => writePose(joint, poses));
    return item("Pose", properties, subposes.join(""));
  }

  const frames = [...times]
    .toSorted((a, b) => a - b)
    .map((time) =>
      item("Keyframe", `<float name="Time">${time}</float>`, writePose(root, sample(time))),
    );
  const properties = nameProperty(clip.name) + `<bool name="Loop">${clip.loop}</bool>`;
  return item("KeyframeSequence", properties, `\n${frames.join("\n")}\n`);
}

export function animationXml(clip: AnimationClip): string {
  return xmlDocument(keyframeSequence(clip, xmlWriter().item));
}

const shapes: Record<RigPart["shape"], number> = { Block: 1, Ball: 0, Cylinder: 2 };
const materials: Record<NonNullable<RigPart["material"]>, number> = {
  SmoothPlastic: 272,
  Metal: 1088,
  Wood: 512,
  Slate: 800,
  Neon: 288,
};

function partProperties(
  name: string,
  world: Matrix4,
  [x, y, z]: RigPart["size"],
  anchored: boolean,
  transparency: number,
): string {
  return (
    nameProperty(name) +
    coordinateFrame(world) +
    `<Vector3 name="size"><X>${x}</X><Y>${y}</Y><Z>${z}</Z></Vector3>` +
    `<bool name="Anchored">${anchored}</bool><bool name="CanCollide">false</bool>` +
    `<float name="Transparency">${transparency}</float>`
  );
}

function jointProperties(name: string, part0: string, part1: string, offset: Matrix4): string {
  return (
    nameProperty(name) +
    `<Ref name="Part0">${part0}</Ref><Ref name="Part1">${part1}</Ref>` +
    coordinateFrame(offset, "C0") +
    coordinateFrame(identity, "C1")
  );
}

export function rigXml(model: RigModel): string {
  const { referent, item } = xmlWriter();
  const rootId = referent();
  const pivotIds = new Map([[root, rootId]]);
  const rest = createSampler(rigPlayback(model))(0);
  const pivotSize = [0.2, 0.2, 0.2] as const;
  const rootWorld = new Matrix4().makeTranslation(0, model.rootHeight, 0);
  const rootPart = item("Part", partProperties(root, rootWorld, pivotSize, true, 1), "", rootId);

  const pivots = model.joints.map((joint) => {
    const id = referent();
    pivotIds.set(joint.name, id);
    const world = rest.get(joint.name)!.world;
    const motor = item(
      "Motor6D",
      jointProperties(
        joint.name,
        pivotIds.get(joint.parent)!,
        id,
        new Matrix4().makeTranslation(...joint.offset),
      ),
    );

    const parts = joint.parts.map((part, index) => {
      const partId = referent();
      const local = partFrame(part);
      const frame = world.clone().multiply(local);
      const color = 0xff000000 + Number.parseInt(part.color.slice(1), 16);
      const properties =
        partProperties(`${joint.name} Part ${index + 1}`, frame, part.size, false, 0) +
        `<token name="shape">${shapes[part.shape]}</token>` +
        `<token name="Material">${materials[part.material ?? "SmoothPlastic"]}</token>` +
        `<Color3uint8 name="Color3uint8">${color}</Color3uint8>`;
      const weld = item("Weld", jointProperties("Weld", id, partId, local));
      return item("Part", properties, weld, partId);
    });
    return item(
      "Part",
      partProperties(joint.name, world, pivotSize, false, 1),
      motor + parts.join(""),
      id,
    );
  });

  const animator = item("Animator", nameProperty("Animator"));
  const controller = item("AnimationController", nameProperty("AnimationController"), animator);
  const clips = model.clips.map((motion) => keyframeSequence(rigPlayback(model, motion), item));
  const animations = item("Folder", nameProperty("Animation Clips"), clips.join("\n"));
  const properties = nameProperty(model.name) + `<Ref name="PrimaryPart">${rootId}</Ref>`;
  const contents = [rootPart, ...pivots, controller, animations].join("\n");
  return xmlDocument(
    item("Model", properties, `\n${contents}\n`),
    '<Meta name="ExplicitAutoJoints">true</Meta>\n',
  );
}

function downloadFilename(name: string, fallback: string): string {
  const safe = name.normalize().replaceAll(/[^\p{L}\p{M}\p{N} _-]+/gu, "-");
  const stem = Array.from(safe)
    .slice(0, 60)
    .join("")
    .replaceAll(/^[ _-]+|[ _-]+$/g, "");
  const reserved = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(stem);
  return (reserved ? "_" + stem : stem || fallback) + ".rbxmx";
}

function downloadXml(xml: string, filename: string): void {
  const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}

export function downloadAnimation(clip: AnimationClip): void {
  downloadXml(animationXml(clip), downloadFilename(clip.name, "animation"));
}

export function downloadRig(model: RigModel): void {
  downloadXml(rigXml(model), downloadFilename(model.name, "rig"));
}
