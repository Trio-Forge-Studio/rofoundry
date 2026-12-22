import type { AnimationClip, AnimationJoint } from "@rofoundry/contracts";
import { createSampler, rootHeight, skeleton } from "@rofoundry/contracts/motion";
import { encodeRgbaPng } from "../Png.ts";
import { downsample, tile } from "./ImagePng.ts";
import {
  background,
  emptyBounds,
  gridSpacing,
  groundGrid,
  include,
  round,
  sheetCamera,
  unit,
  type Vector,
} from "./SheetCamera.ts";

const size = 256;
const moments = 8;
// Draw at twice the size, then average, so edges stay smooth.
const canvas = { width: size * 2, height: size * 2 };
const light = unit([0.5, 0.9, -0.7]);

// The rig faces -Z, so its right side is +X.
const views = { front: [0.55, 0.3, -1], side: [1, 0.2, -0.12] } as const;

const colorOf = (joint: AnimationJoint): Vector =>
  joint === "Head"
    ? [240, 205, 120]
    : joint.startsWith("Left")
      ? [88, 152, 240]
      : joint.startsWith("Right")
        ? [240, 128, 72]
        : [176, 184, 198];

interface Box {
  readonly corners: readonly Vector[];
  readonly color: Vector;
}

// Corner i has bit 0 for +X, bit 1 for +Y and bit 2 for +Z.
const faces = [
  [0, 2, 6, 4],
  [1, 3, 7, 5],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 1, 3, 2],
  [4, 5, 7, 6],
] as const;

type Elements = ArrayLike<number>;
function box(m: Elements, center: Vector, [x, y, z]: Vector, color: Vector): Box {
  const corners = Array.from({ length: 8 }, (_, i): Vector => {
    const px = center[0] + (i & 1 ? x : -x) / 2;
    const py = center[1] + (i & 2 ? y : -y) / 2;
    const pz = center[2] + (i & 4 ? z : -z) / 2;
    const at = (row: number) => m[row]! * px + m[row + 4]! * py + m[row + 8]! * pz + m[row + 12]!;
    return [at(0), at(1), at(2)];
  });
  return { corners, color };
}

function rigBoxes(clip: AnimationClip) {
  const sample = createSampler(clip);
  const bones = skeleton(clip.rig);
  return (time: number) => {
    const poses = sample(time);
    return bones.flatMap(({ joint, size: { x, y, z } }) => {
      const { elements } = poses.get(joint)!.world;
      const part = box(elements, [0, 0, 0], [x, y, z], colorOf(joint));
      if (joint !== "Head") return part;
      // A dark visor shows which way the rig faces.
      const visor: Vector = [x * 0.7, y * 0.22, 0.08];
      return [part, box(elements, [0, y * 0.12, -z / 2], visor, [35, 40, 52])];
    });
  };
}

/** Eight moments: both ends, then the keys furthest from them, then the middle of wide gaps. */
export function sheetTimes({ duration, tracks }: AnimationClip) {
  const chosen = [0, duration];
  const keys = tracks.flatMap((track) => track.keys.map(({ time }) => time));
  while (chosen.length < moments) {
    const distance = (time: number) => Math.min(...chosen.map((other) => Math.abs(other - time)));
    const key = keys.reduce((best, time) => (distance(time) > distance(best) ? time : best), 0);
    if (distance(key) >= duration / 24) {
      chosen.push(key);
      continue;
    }
    const times = chosen.toSorted((a, b) => a - b);
    const gaps = times.slice(1).map((time, i) => time - times[i]!);
    // Rounding must not make a later gap look wider than an equal earlier one.
    const widest = gaps.findIndex((gap) => gap > Math.max(...gaps) - 1e-9);
    chosen.push(times[widest]! + gaps[widest]! / 2);
  }
  return chosen.toSorted((a, b) => a - b);
}

function drawCell(boxes: readonly Box[], camera: ReturnType<typeof sheetCamera>) {
  const { width, height } = canvas;
  const pixels = Buffer.alloc(width * height * 4, Buffer.from([...background, 255]));
  const nearest = new Float32Array(width * height).fill(Infinity);

  // A sheet tests millions of pixels while the server waits, so the loop allocates nothing.
  function triangle(points: readonly ReturnType<typeof camera.project>[], color: Vector) {
    const [a, b, c] = [points[0]!, points[1]!, points[2]!];
    const [red, green, blue] = color;
    const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    if (Math.abs(area) < 1e-6) return;
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const toY = Math.min(height - 1, Math.ceil(Math.max(...ys)));
    const toX = Math.min(width - 1, Math.ceil(Math.max(...xs)));
    const fromX = Math.max(0, Math.floor(Math.min(...xs)));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= toY; y++) {
      const py = y + 0.5;
      for (let x = fromX; x <= toX; x++) {
        const px = x + 0.5;
        const v = ((px - a.x) * (c.y - a.y) - (c.x - a.x) * (py - a.y)) / area;
        const w = ((b.x - a.x) * (py - a.y) - (px - a.x) * (b.y - a.y)) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const depth = 1 / ((1 - v - w) / a.depth + v / b.depth + w / c.depth);
        const pixel = y * width + x;
        if (depth >= nearest[pixel]!) continue;
        nearest[pixel] = depth;
        pixels[pixel * 4] = red;
        pixels[pixel * 4 + 1] = green;
        pixels[pixel * 4 + 2] = blue;
      }
    }
  }

  // The ground goes first and leaves no depth, so a foot below it stays visible.
  for (const [from, to] of groundGrid(camera)) {
    const [a, b] = [camera.project(from), camera.project(to)];
    if (a.depth <= 0 || b.depth <= 0) continue;
    const steps = Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
    for (let i = 0; i <= steps; i++) {
      const x = Math.floor(a.x + ((b.x - a.x) * i) / steps);
      const y = Math.floor(a.y + ((b.y - a.y) * i) / steps);
      for (const dx of [0, 1])
        if (x + dx >= 0 && x + dx < width && y >= 0 && y < height)
          pixels.set([54, 63, 80], (y * width + x + dx) * 4);
    }
  }
  for (const { corners, color } of boxes) {
    const center = corners[0]!.map((value, axis) => (value + corners[7]![axis]!) / 2);
    const projected = corners.map(camera.project);
    for (const face of faces) {
      const middle = [0, 1, 2].map(
        (axis) => (corners[face[0]]![axis]! + corners[face[2]]![axis]!) / 2 - center[axis]!,
      );
      const normal = unit([middle[0]!, middle[1]!, middle[2]!]);
      const lit =
        0.55 +
        0.45 *
          Math.max(
            0,
            normal.reduce((sum, n, i) => sum + n * light[i]!, 0),
          );
      const shade: Vector = [color[0] * lit, color[1] * lit, color[2] * lit];
      const [a, b, c, d] = face.map((index) => projected[index]!);
      triangle([a!, b!, c!], shade);
      triangle([a!, c!, d!], shade);
    }
  }
  return downsample({ width, height, pixels }, size, size);
}

/** Draws eight poses from the front, then the same eight from the rig's right side. */
export async function animationSheet(clip: AnimationClip) {
  const times = sheetTimes(clip);
  const frames = times.map(rigBoxes(clip));
  const bounds = emptyBounds();
  for (const { corners } of frames.flat()) for (const corner of corners) include(bounds, corner);
  include(bounds, [0, 0, 0]);
  const front = sheetCamera(bounds, views.front, canvas);
  const side = sheetCamera(bounds, views.side, canvas);
  const cells = [front, side].flatMap((camera) => frames.map((boxes) => drawCell(boxes, camera)));
  const { width, height, pixels } = tile(cells, 4);
  // The game places the camera around the root part, which stands above the ground.
  const fromRoot = ([x, y, z]: readonly number[]) => [x!, round(y! - rootHeight(clip.rig)), z!];
  return {
    png: await encodeRgbaPng(width, height, Buffer.from(pixels.buffer)),
    times: times.map(round),
    camera: {
      from: fromRoot(front.pose.from),
      at: fromRoot(front.pose.at),
      fieldOfView: front.pose.fieldOfView,
    },
    gridStuds: gridSpacing(front.radius),
  };
}
