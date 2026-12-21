import type { AnimationClip, AnimationJoint } from "@rofoundry/contracts";
import { Matrix4 } from "three";
import { createSampler, skeleton } from "./skeleton.ts";

const root = "HumanoidRootPart";
type PoseName = AnimationJoint | typeof root;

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

function coordinateFrame(matrix: Matrix4): string {
  const components = cframeComponents.map(
    ([tag, index]) => `<${tag}>${matrix.elements[index]}</${tag}>`,
  );
  return '<CoordinateFrame name="CFrame">' + components.join("") + "</CoordinateFrame>";
}

const rootFrame = coordinateFrame(new Matrix4());
const linear = '<token name="EasingStyle">0</token>';

export function animationXml(clip: AnimationClip): string {
  const children = new Map<PoseName, AnimationJoint[]>();
  for (const { joint, parent } of skeleton(clip.rig)) {
    const siblings = children.get(parent) ?? [];
    siblings.push(joint);
    children.set(parent, siblings);
  }

  const times = new Set([0, clip.duration]);
  const animated = new Set<AnimationJoint>();
  for (const { joint, keys } of clip.tracks) {
    animated.add(joint);
    for (const { time } of keys) times.add(time);
  }

  const sample = createSampler(clip);
  function writePose(name: PoseName, poses: ReturnType<typeof sample>): string {
    let properties = `<string name="Name">${name}</string>`;
    if (name === root) {
      properties += rootFrame;
    } else if (animated.has(name)) {
      properties += coordinateFrame(poses.get(name)!.motor) + linear;
    }
    // Untracked joints use Roblox's identity CFrame and linear easing defaults.
    const subposes = (children.get(name) ?? []).map((joint) => writePose(joint, poses));
    return `<Item class="Pose"><Properties>${properties}</Properties>${subposes.join("")}</Item>`;
  }

  const frames = [...times]
    .toSorted((a, b) => a - b)
    .map((time) => {
      const properties = `<float name="Time">${time}</float>`;
      return `<Item class="Keyframe"><Properties>${properties}</Properties>${writePose(root, sample(time))}</Item>`;
    });
  const sequence = `<string name="Name">${xmlText(clip.name)}</string><bool name="Loop">${clip.loop}</bool>`;
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<roblox version="4">\n' +
    `<Item class="KeyframeSequence"><Properties>${sequence}</Properties>\n` +
    frames.join("\n") +
    "\n</Item>\n</roblox>\n"
  );
}

function animationFilename(name: string): string {
  const safe = name.normalize().replaceAll(/[^\p{L}\p{M}\p{N} _-]+/gu, "-");
  const stem = Array.from(safe)
    .slice(0, 60)
    .join("")
    .replaceAll(/^[ _-]+|[ _-]+$/g, "");
  const reserved = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(stem);
  return (reserved ? "_" + stem : stem || "animation") + ".rbxmx";
}

export function downloadAnimation(clip: AnimationClip): void {
  const blob = new Blob([animationXml(clip)], { type: "application/xml;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = animationFilename(clip.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}
