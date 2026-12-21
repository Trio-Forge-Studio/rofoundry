import type { Vfx, VfxBeam, VfxLayer, VfxParticles, VfxTrail } from "@rofoundry/contracts";
import { expect, it } from "vitest";
import { simulate, visitParticleBounds } from "@rofoundry/contracts/vfx";

const style = {
  name: "Glow",
  start: 0,
  end: 2,
  color: [
    [0, "#000000"],
    [1, "#ff0000"],
  ],
  transparency: [
    [0, 0],
    [1, 1],
  ],
} as const;

const particles: VfxParticles = {
  ...style,
  kind: "particles",
  position: [1, 2, 3],
  direction: [0, 3, 0],
  spread: 0,
  burst: 2,
  rate: 2,
  lifetime: [1.5, 1.5],
  speed: [4, 4],
  acceleration: [2, 0, 0],
  drag: 0,
  size: [
    [0, 2],
    [1, 5],
  ],
  rotation: [90, 90],
  rotSpeed: [-180, -180],
  texture: "glow",
};

function effect(layers: readonly VfxLayer[], duration = 4, seed = 41): Vfx {
  return { version: 1, name: "Preview", duration, seed, layers };
}

it("emits at the burst and rate times, ages the particles, and clips playback", () => {
  const seek = simulate(effect([{ ...particles, start: 0.5, end: 1.5 }], 2.25));
  expect(seek(0.49)).toEqual([[]]);
  expect(seek(0.5)[0]).toHaveLength(2);
  expect(seek(0.99)[0]).toHaveLength(2);
  const [first, second, emitted] = seek(1)[0]!;
  expect(first).toMatchObject({ position: [1.25, 4, 3], color: "#550000", size: 3, rotation: 0 });
  expect(first?.opacity).toBeCloseTo(2 / 3);
  expect(second).toEqual(first);
  expect(emitted).toEqual({
    position: [1, 2, 3],
    color: "#000000",
    size: 2,
    opacity: 1,
    rotation: Math.PI / 2,
  });
  expect(seek(1.5)[0]).toHaveLength(3);
  expect(seek(2)[0]).toHaveLength(1);
  expect(seek(2.25)[0]).toHaveLength(1);
  expect(seek(2.251)).toEqual([[]]);
});

it("recreates the same spread and particle motion on replay and out-of-order seeks", () => {
  const layer: VfxParticles = {
    ...particles,
    position: [0, 0, 0],
    direction: [1, 1, 1],
    spread: 30,
    acceleration: [0, 0, 0],
    speed: [4, 8],
    lifetime: [0.75, 2],
    rotation: [-180, 180],
    rotSpeed: [-90, 90],
    burst: 24,
    rate: 0,
  };
  const definition = effect([layer]);
  const seek = simulate(definition);
  const frame = seek(0.5);
  expect(frame[0]).toHaveLength(24);
  for (const point of frame[0]!) {
    const [x, y, z] = point.position;
    const length = Math.hypot(x, y, z);
    expect(length).toBeGreaterThanOrEqual(2);
    expect(length).toBeLessThan(4);
    expect((x + y + z) / (Math.sqrt(3) * length)).toBeGreaterThanOrEqual(Math.cos(Math.PI / 6));
  }
  expect(seek(3)).toEqual([[]]);
  seek(0);
  expect(seek(0.5)).toEqual(frame);
  expect(simulate(definition)(0.5)).toEqual(frame);
  expect(simulate(effect([layer], 4, 42))(0.5)).not.toEqual(frame);
});

it("integrates acceleration while velocity loses half its speed per drag unit", () => {
  const layer: VfxParticles = {
    ...particles,
    position: [0, 0, 0],
    direction: [1, 0, 0],
    acceleration: [0, -3, 0],
    burst: 1,
    rate: 0,
    drag: 1,
  };
  const point = simulate(effect([layer]))(1)[0]?.[0];
  expect(point?.position[0]).toBeCloseTo(2 / Math.LN2);
  expect(point?.position[1]).toBeCloseTo((-3 * (1 - 0.5 / Math.LN2)) / Math.LN2);
  const almostUndamped = simulate(effect([{ ...layer, drag: 1e-12 }]))(1)[0]?.[0];
  expect(almostUndamped?.position[0]).toBeCloseTo(4);
  expect(almostUndamped?.position[1]).toBeCloseTo(-1.5);
});

function particleBoundsX(definition: Vfx) {
  let min = Infinity;
  let max = -Infinity;
  visitParticleBounds(definition, ([x], radius) => {
    min = Math.min(min, x - radius);
    max = Math.max(max, x + radius);
  });
  return [min, max];
}

it("bounds a fast particle whose entire lifetime falls between preview samples", () => {
  const layer: VfxParticles = {
    ...particles,
    start: 0.1,
    end: 0.2,
    direction: [1, 0, 0],
    acceleration: [0, 0, 0],
    burst: 1,
    rate: 0,
    lifetime: [0.5, 0.5],
    speed: [1000, 1000],
    size: [
      [0, 2],
      [1, 2],
    ],
  };
  const [min, max] = particleBoundsX(effect([layer], 15));
  expect(min).toBeCloseTo(0);
  expect(max).toBeCloseTo(502);
});

it.each([
  { drag: 0, acceleration: -4, distance: 2 },
  { drag: 1, acceleration: -4 * Math.LN2, distance: 4 * (1 / Math.LN2 - 1) },
])(
  "bounds the turning point inside the lifetime with $drag drag",
  ({ drag, acceleration, distance }) => {
    const layer: VfxParticles = {
      ...particles,
      direction: [1, 0, 0],
      acceleration: [acceleration, 0, 0],
      burst: 1,
      rate: 0,
      drag,
      size: [
        [0, 2],
        [1, 2],
      ],
    };
    const [, max] = particleBoundsX(effect([layer]));
    expect(max).toBeCloseTo(2 + distance);
  },
);

it("clips particle travel and the size envelope to the playback duration", () => {
  const layer: VfxParticles = {
    ...particles,
    start: 0.75,
    end: 1,
    direction: [1, 0, 0],
    acceleration: [0, 0, 0],
    burst: 1,
    rate: 0,
    lifetime: [0.5, 0.5],
    size: [
      [0, 2],
      [0.5, 8],
      [1, 32],
    ],
  };
  const [, max] = particleBoundsX(effect([layer], 1));
  expect(max).toBeCloseTo(6);
});

it("tapers beams and samples each authored color and transparency stop", () => {
  const layer: VfxBeam = {
    ...style,
    kind: "beam",
    start: 0.5,
    from: [0, 1, 0],
    to: [4, 1, 0],
    width0: 1,
    width1: 3,
    color: [
      [0, "#000000"],
      [0.25, "#00ff00"],
      [1, "#0000ff"],
    ],
    transparency: [
      [0, 1],
      [0.5, 0],
      [1, 1],
    ],
  };
  const seek = simulate(effect([layer]));
  expect(seek(0.49)).toEqual([[]]);
  expect(seek(0.5)).toEqual([
    [
      { position: [0, 1, 0], color: "#000000", opacity: 0, size: 1, rotation: 0 },
      { position: [1, 1, 0], color: "#00ff00", opacity: 0.5, size: 1.5, rotation: 0 },
      { position: [2, 1, 0], color: "#00aa55", opacity: 1, size: 2, rotation: 0 },
      { position: [4, 1, 0], color: "#0000ff", opacity: 0, size: 3, rotation: 0 },
    ],
  ]);
  expect(seek(2)).toEqual([[]]);
});

it("keeps trail corners and width stops as the history shrinks after emission", () => {
  const layer: VfxTrail = {
    ...style,
    kind: "trail",
    path: [
      [0, [0, 0, 0]],
      [0.5, [2, 0, 0]],
      [1, [2, 4, 0]],
    ],
    lifetime: 1.25,
    width: [
      [0, 4],
      [0.5, 2],
      [1, 0],
    ],
  };
  const seek = simulate(effect([layer]));
  expect(seek(0)).toEqual([[]]);
  const active = seek(1.5)[0]!;
  expect(active.map((point) => point.position)).toEqual([
    [2, 2, 0],
    [2, 0, 0],
    [1.75, 0, 0],
    [0.5, 0, 0],
  ]);
  expect(active[0]).toMatchObject({ color: "#000000", opacity: 1, size: 4 });
  expect(active[2]).toMatchObject({ color: "#800000", opacity: 0.5, size: 2 });
  expect(active[3]).toMatchObject({ color: "#ff0000", opacity: 0, size: 0 });

  const fading = seek(2.5)[0]!;
  expect(fading[0]).toMatchObject({ position: [2, 4, 0], color: "#660000", opacity: 0.6 });
  expect(fading.at(-1)).toMatchObject({ position: [2, 1, 0], opacity: 0 });
  expect(seek(3.25)).toEqual([[]]);
});
