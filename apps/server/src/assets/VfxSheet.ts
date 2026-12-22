import type { Vfx, VfxParticles } from "@rofoundry/contracts";
import { simulate, type FramePoint } from "@rofoundry/contracts/vfx";
import { encodeRgbaPng } from "../Png.ts";
import { tile } from "./ImagePng.ts";
import {
  background,
  emptyBounds,
  gridSpacing,
  groundGrid,
  include,
  round,
  sheetCamera,
  type Vector,
} from "./SheetCamera.ts";

type Frame = ReturnType<ReturnType<typeof simulate>>;

const cell = { width: 256, height: 192 };
const columns = 4;
const maskSize = 128;

// The same three-quarter view that the desktop opens on.
const direction: Vector = [0.45, 0.33, 1];

const fract = (x: number) => x - Math.floor(x);
const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function hash(x: number, y: number) {
  const a = fract(x * 0.1031);
  const b = fract(y * 0.1031);
  const shift = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  return fract((a + b + 2 * shift) * (a + shift));
}

function noise(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [smoothstep(0, 1, x - i), smoothstep(0, 1, y - j)];
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

// These follow the sprite shapes in the desktop's fragment shader.
const shapes: Record<VfxParticles["texture"], (x: number, y: number) => number> = {
  glow: (x, y) => Math.max(1 - Math.hypot(x, y), 0) ** 2.6,
  spark: (x, y) => 1 - smoothstep(0.05, 1, Math.abs(x) * 5 + Math.abs(y)),
  smoke: (x, y) =>
    (1 - smoothstep(0.15, 1, Math.hypot(x, y))) *
    smoothstep(
      0.08,
      0.75,
      0.55 * noise(x * 3, y * 3) + 0.3 * noise(x * 7, y * 7) + 0.15 * noise(x * 15, y * 15),
    ),
  ring: (x, y) => {
    const offset = Math.abs(Math.hypot(x, y) - 0.85);
    return Math.exp(-48 * offset) + 0.2 * Math.exp(-12 * offset);
  },
  disc: (x, y) => 1 - smoothstep(0.91, 1, Math.hypot(x, y)),
};

const masks = new Map<VfxParticles["texture"], Float32Array>();
function maskFor(texture: VfxParticles["texture"]) {
  let mask = masks.get(texture);
  if (!mask) {
    const shape = shapes[texture];
    const at = (i: number) => ((i + 0.5) / maskSize) * 2 - 1;
    mask = Float32Array.from({ length: maskSize ** 2 }, (_, i) =>
      Math.min(1, shape(at(i % maskSize), at(Math.floor(i / maskSize)))),
    );
    masks.set(texture, mask);
  }
  return mask;
}

const channels = (hex: string): Vector => {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
};

/** Eight even moments, plus up to four for layers too brief to show in any of them. */
function moments(effect: Vfx, sample: (time: number) => Frame) {
  const times = Array.from({ length: 8 }, (_, i) => ((i + 0.5) / 8) * effect.duration);
  const seen = new Set<number>();
  const mark = (time: number) => {
    for (const [index, points] of sample(time).entries())
      if (points.some(({ opacity, size }) => opacity > 0.02 && size > 0)) seen.add(index);
  };
  times.forEach(mark);
  for (const [index, layer] of effect.layers.entries()) {
    if (times.length === 12 || seen.has(index)) continue;
    const time = (layer.start + layer.end) / 2;
    times.push(time);
    mark(time);
  }
  return times.toSorted((a, b) => a - b);
}

function camera(frames: readonly Frame[]) {
  const bounds = emptyBounds();
  for (const { position, size, opacity } of frames.flat(2))
    if (opacity >= 0.05) include(bounds, position, size / 2);
  return sheetCamera(bounds, direction, cell);
}

function drawCell(
  effect: Vfx,
  frame: Frame,
  { target, radius, project }: ReturnType<typeof camera>,
) {
  const { width, height } = cell;
  const pixels = new Float32Array(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = background[i % 3]!;

  // The pixel loops run millions of times while the server waits, so they allocate nothing.
  function blend(
    pixel: number,
    red: number,
    green: number,
    blue: number,
    alpha: number,
    emission: number,
  ) {
    const keep = 1 - alpha * (1 - emission);
    const i = pixel * 3;
    pixels[i] = Math.min(255, pixels[i]! * keep + red * alpha);
    pixels[i + 1] = Math.min(255, pixels[i + 1]! * keep + green * alpha);
    pixels[i + 2] = Math.min(255, pixels[i + 2]! * keep + blue * alpha);
  }

  // Keep the strongest segment per pixel, so joints and overlapping keys are not drawn twice.
  function ribbons(strips: readonly (readonly FramePoint[])[], emission: number) {
    const alphas = new Float32Array(width * height);
    const colors = new Float64Array(width * height * 3);
    for (const points of strips) {
      const projected = points.map(({ position, size, opacity, color }) =>
        Object.assign(project(position), { size, opacity, color: channels(color) }),
      );
      for (let n = 1; n < projected.length; n++) {
        const [a, b] = [projected[n - 1]!, projected[n]!];
        const [ra, rb] = [(a.size * a.scale) / 2, (b.size * b.scale) / 2];
        const reach = Math.max(ra, rb, 0.7) + 1;
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const lengthSquared = dx * dx + dy * dy;
        const fromY = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
        const toY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + reach));
        const fromX = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
        const toX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + reach));
        for (let y = fromY; y <= toY; y++) {
          const py = y + 0.5 - a.y;
          for (let x = fromX; x <= toX; x++) {
            const px = x + 0.5 - a.x;
            const t = lengthSquared
              ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSquared))
              : 0;
            const half = mix(ra, rb, t);
            // Widen a line thinner than a pixel and dim it by the same factor.
            const drawn = Math.max(half, 0.7);
            const ox = px - t * dx;
            const oy = py - t * dy;
            const away = ox * ox + oy * oy;
            if (away >= drawn * drawn) continue;
            const edge = Math.sqrt(away) / drawn;
            const alpha =
              mix(a.opacity, b.opacity, t) * (half / drawn) * (1 - smoothstep(0.72, 1, edge));
            const pixel = y * width + x;
            if (alpha <= alphas[pixel]!) continue;
            alphas[pixel] = alpha;
            colors[pixel * 3] = mix(a.color[0], b.color[0], t);
            colors[pixel * 3 + 1] = mix(a.color[1], b.color[1], t);
            colors[pixel * 3 + 2] = mix(a.color[2], b.color[2], t);
          }
        }
      }
    }
    for (let pixel = 0; pixel < alphas.length; pixel++) {
      const alpha = alphas[pixel]!;
      if (alpha === 0) continue;
      const i = pixel * 3;
      blend(pixel, colors[i]!, colors[i + 1]!, colors[i + 2]!, alpha, emission);
    }
  }

  function sprites(
    layer: VfxParticles,
    points: readonly FramePoint[],
    budget: { screens: number },
  ) {
    const mask = maskFor(layer.texture);
    const visible = points
      .filter(({ size, opacity }) => size && opacity)
      .map((point) => ({ point, at: project(point.position) }))
      .toSorted((a, b) => b.at.depth - a.at.depth);
    for (const { point, at } of visible) {
      const half = Math.max((point.size * at.scale) / 2, 0.5);
      const cost = Math.min(1, (4 * half * half) / (width * height));
      if (cost > budget.screens) continue;
      budget.screens -= cost;
      const reach = half * Math.SQRT2;
      const [cos, sin] = [Math.cos(point.rotation), Math.sin(point.rotation)];
      const [red, green, blue] = channels(point.color);
      for (
        let y = Math.max(0, Math.floor(at.y - reach));
        y <= Math.min(height - 1, Math.ceil(at.y + reach));
        y++
      ) {
        for (
          let x = Math.max(0, Math.floor(at.x - reach));
          x <= Math.min(width - 1, Math.ceil(at.x + reach));
          x++
        ) {
          const dx = (x + 0.5 - at.x) / half;
          const dy = (at.y - y - 0.5) / half;
          const u = Math.floor(((dx * cos + dy * sin + 1) / 2) * maskSize);
          const v = Math.floor(((dy * cos - dx * sin + 1) / 2) * maskSize);
          if (u < 0 || v < 0 || u >= maskSize || v >= maskSize) continue;
          const alpha = mask[v * maskSize + u]! * point.opacity;
          if (alpha > 0.002)
            blend(y * width + x, red, green, blue, alpha, layer.lightEmission ?? 0);
        }
      }
    }
  }

  ribbons(
    groundGrid({ target, radius }).map((line) =>
      line.map((position) => ({
        position,
        color: "#75859e",
        opacity: 0.35,
        size: radius / 60,
        rotation: 0,
      })),
    ),
    0,
  );
  const budget = { screens: 12 };
  for (const [index, layer] of effect.layers.entries()) {
    const points = frame[index]!;
    if (layer.kind === "particles") sprites(layer, points, budget);
    else ribbons([points], layer.lightEmission ?? 0);
  }
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < pixels.length; i++) rgba[Math.floor(i / 3) * 4 + (i % 3)] = pixels[i]!;
  return { width, height, pixels: rgba };
}

/** Draws moments of an effect from one camera, left to right then top to bottom. */
export async function vfxSheet(effect: Vfx) {
  const sample = simulate(effect);
  const times = moments(effect, sample);
  const frames = times.map(sample);
  const view = camera(frames);
  const { width, height, pixels } = tile(
    frames.map((frame) => drawCell(effect, frame, view)),
    columns,
  );
  return {
    png: await encodeRgbaPng(width, height, Buffer.from(pixels.buffer)),
    times: times.map(round),
    camera: view.pose,
    gridStuds: gridSpacing(view.radius),
  };
}
