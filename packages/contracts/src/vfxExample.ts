import type { Vfx, VfxLayer, VfxTrail } from "./vfx.ts";

const spectrum = [
  [0, "#ecffff"],
  [0.18, "#62fbff"],
  [0.55, "#548aff"],
  [1, "#a140ff"],
] as const;
const fade = [
  [0, 0],
  [0.45, 0.12],
  [1, 1],
] as const;
const origin = [0, 1.8, 0] as const;
const stationary = {
  kind: "particles",
  position: origin,
  direction: [0, 1, 0],
  spread: 180,
  start: 0,
  end: 2.5,
  speed: [0, 0],
  drag: 0,
  acceleration: [0, 0, 0],
  rotation: [0, 0],
  rotSpeed: [0, 0],
  lightEmission: 1,
  color: spectrum,
  transparency: fade,
} as const;

function spiral(name: string, side: number, color: VfxTrail["color"]): VfxTrail {
  return {
    name,
    kind: "trail",
    start: 0,
    end: 2.4,
    lifetime: 0.83,
    lightEmission: 0.85,
    path: Array.from({ length: 97 }, (_, i) => {
      const t = i / 96;
      const angle = t * Math.PI * 4.5;
      const radius = side * (0.1 + 2.35 * Math.sin(Math.PI * t));
      return [
        t,
        [
          radius * Math.cos(angle),
          1.8 - 1.6 * Math.cos(3 * Math.PI * t),
          i === 0 ? 0 : radius * Math.sin(angle),
        ],
      ] as const;
    }),
    width: [
      [0, 0.055],
      [0.1, 0.32],
      [0.56, 0.16],
      [1, 0],
    ],
    color,
    transparency: fade,
  };
}

const layers: readonly VfxLayer[] = [
  {
    ...stationary,
    name: "Corona",
    texture: "glow",
    burst: 1,
    rate: 6,
    lifetime: [0.6, 0.9],
    size: [
      [0, 0.5],
      [0.28, 2.1],
      [1, 4.2],
    ],
    transparency: [
      [0, 0.3],
      [1, 1],
    ],
  },
  {
    ...stationary,
    name: "Star core",
    texture: "disc",
    burst: 1,
    rate: 8,
    lifetime: [0.35, 0.55],
    size: [
      [0, 0.04],
      [0.2, 0.46],
      [1, 0],
    ],
  },
  {
    ...stationary,
    name: "Ion sparks",
    texture: "spark",
    burst: 85,
    rate: 120,
    lifetime: [0.5, 1.25],
    speed: [1, 6],
    drag: 2,
    acceleration: [0, 1.2, 0],
    rotation: [-180, 180],
    rotSpeed: [-50, 50],
    size: [
      [0, 0.02],
      [0.24, 0.24],
      [1, 0.01],
    ],
  },
  spiral("Azure orbit", 1, spectrum),
  spiral("Solar orbit", -1, [
    [0, "#fff9e3"],
    [0.25, "#ffc174"],
    [0.64, "#ff5274"],
    [1, "#c134ff"],
  ]),
  {
    name: "Light pillar",
    kind: "beam",
    from: [0, 0, 0],
    to: [0, 4.5, 0],
    width0: 0.17,
    width1: 0.028,
    color: spectrum,
    transparency: [
      [0, 1],
      [0.4, 0.15],
      [1, 1],
    ],
    lightEmission: 1,
    start: 0,
    end: 2.5,
  },
  {
    ...stationary,
    name: "Release",
    texture: "ring",
    start: 2.4,
    end: 2.5,
    burst: 2,
    rate: 0,
    lifetime: [0.55, 0.87],
    size: [
      [0, 0.1],
      [0.36, 3.8],
      [1, 6.8],
    ],
  },
];
export const exampleVfx: Vfx = { version: 1, name: "Binary star", duration: 3.6, seed: 42, layers };

export const vfxGuideExample: Vfx = {
  ...exampleVfx,
  name: "Arc flare",
  layers: [
    ...layers.filter((layer) => layer.kind === "beam" || layer.name === "Ion sparks"),
    {
      ...spiral("Sweep", 1, spectrum),
      path: [
        [0, [-2, 0, 0]],
        [0.5, [0, 1.8, 1]],
        [1, [2, 0, 0]],
      ],
    },
  ],
};
