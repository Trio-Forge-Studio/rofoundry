import type { RigJoint, RigModel, RigMotion, RigPart } from "@rofoundry/contracts";

type Point = RigPart["position"];
type PlanePoint = readonly [number, number];
type Track = RigMotion["tracks"][number];
type Pose = Omit<Track["keys"][number], "time">;

const ink = "#29203F";
const plum = "#563965";
const violet = "#825BBD";
const lagoon = "#237B9A";
const teal = "#2DCCB9";
const mint = "#A0F3D9";
const coral = "#FF8192";
const rose = "#B54980";
const amber = "#F9B962";
const ivory = "#FFF0BB";

function bead(
  diameter: number,
  position: Point,
  color: string,
  material?: RigPart["material"],
): RigPart {
  return {
    shape: "Ball",
    size: [diameter, diameter, diameter],
    position,
    color,
    ...(material && { material }),
  };
}

function disc(
  diameter: number,
  depth: number,
  position: PlanePoint,
  color: string,
  material?: RigPart["material"],
): RigPart {
  return {
    shape: "Cylinder",
    size: [depth, diameter, diameter],
    position: [...position, 0],
    rotation: [0, 90, 0],
    color,
    ...(material && { material }),
  };
}

function stroke(
  from: PlanePoint,
  to: PlanePoint,
  width: number,
  depth: number,
  color: string,
  border = 0,
): RigPart {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  return {
    shape: "Block",
    size: [Math.hypot(dx, dy) + border, width + border, depth],
    position: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0],
    rotation: [0, 0, Math.atan2(dy, dx) * (180 / Math.PI)],
    color,
  };
}

function stem(from: Point, to: Point, diameter: number, color: string): RigPart {
  const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  return {
    shape: "Cylinder",
    size: [Math.hypot(dx, dy, dz), diameter, diameter],
    position: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    rotation: [
      0,
      Math.atan2(-dz, dx) * (180 / Math.PI),
      Math.atan2(dy, Math.hypot(dx, dz)) * (180 / Math.PI),
    ],
    color,
  };
}

type Vane = readonly [from: PlanePoint, to: PlanePoint, width: number, color: string];

function membrane(vanes: readonly Vane[]): RigPart[] {
  return vanes.flatMap(([from, to, width, color], index) => [
    stroke(from, to, width, 0.08 + index * 0.003, ink, 0.16),
    stroke(from, to, width, 0.116 + index * 0.005, color),
  ]);
}

function eyespot([x, y]: PlanePoint, scale: number, iris: string): RigPart[] {
  return [
    disc(scale, 0.205, [x, y], ink),
    disc(scale * 0.88, 0.225, [x, y], amber),
    disc(scale * 0.73, 0.245, [x, y], rose),
    disc(scale * 0.56, 0.265, [x - 0.02, y + 0.01], iris),
    disc(scale * 0.32, 0.285, [x - 0.045, y + 0.02], ink),
    disc(scale * 0.11, 0.305, [x - 0.085, y + 0.075], ivory, "Neon"),
  ];
}

const forewing = [
  ...membrane([
    [[0.08, 0.25], [4.23, 2.44], 0.36, lagoon],
    [[0.1, 0.16], [4.6, 1.98], 0.68, teal],
    [[0.1, 0.08], [4.44, 1.46], 0.78, lagoon],
    [[0.12, -0.03], [4.03, 1.01], 0.77, violet],
    [[0.13, -0.12], [3.5, 0.55], 0.67, plum],
    [[0.19, -0.21], [2.74, 0.2], 0.48, violet],
  ]),
  stroke([0.24, 0.15], [2.85, 1.77], 0.075, 0.168, mint),
  stroke([2.85, 1.77], [4.2, 2.32], 0.075, 0.172, mint),
  stroke([0.18, 0.04], [2.64, 0.91], 0.08, 0.17, amber),
  stroke([0.38, -0.19], [2.45, 0.27], 0.065, 0.176, coral),
  ...eyespot([3.24, 1.27], 1.21, teal),
  disc(0.16, 0.18, [3.94, 1.94], ivory),
  disc(0.22, 0.184, [4.27, 1.92], mint),
  disc(0.15, 0.188, [4.36, 1.62], ivory),
  disc(0.13, 0.18, [4.17, 1.33], mint),
  disc(0.13, 0.17, [3.79, 0.61], amber),
  disc(0.105, 0.168, [3.53, 0.47], amber),
];

const hindwing = [
  ...membrane([
    [[0.14, 0.02], [3.24, 0.04], 0.48, plum],
    [[0.1, -0.1], [3.43, -0.47], 0.68, violet],
    [[0.14, -0.17], [3.24, -0.94], 0.73, rose],
    [[0.16, -0.24], [2.87, -1.38], 0.67, coral],
    [[0.13, -0.23], [2.38, -1.63], 0.63, rose],
    [[0.12, -0.19], [1.75, -1.68], 0.54, plum],
    [[2.24, -1.43], [2.63, -2.12], 0.36, violet],
    [[2.63, -2.12], [2.46, -2.61], 0.23, plum],
  ]),
  stroke([0.24, -0.16], [2.22, -0.9], 0.075, 0.18, amber),
  stroke([0.32, -0.32], [1.55, -1.34], 0.07, 0.182, coral),
  stroke([2.54, -1.72], [2.63, -2.13], 0.09, 0.184, amber),
  stroke([2.63, -2.13], [2.48, -2.51], 0.08, 0.17, amber),
  ...eyespot([2.34, -0.98], 0.91, violet),
  disc(0.21, 0.187, [3.07, -0.67], ivory),
  disc(0.145, 0.185, [3, -1.05], amber),
  disc(0.125, 0.186, [2.83, -1.37], ivory),
  disc(0.13, 0.187, [1.86, -1.58], amber),
  bead(0.135, [2.44, -2.64, 0], amber, "Neon"),
];

const sides = [
  { side: "Left", sign: -1 },
  { side: "Right", sign: 1 },
] as const;
type Side = (typeof sides)[number];

function reflect([x, y, z]: Point, sign: Side["sign"]): Point {
  return [x * sign, y, z];
}

function sided(
  { side, sign }: Side,
  name: string,
  parent: string,
  offset: Point,
  parts: readonly RigPart[],
): RigJoint {
  return {
    name: side + name,
    parent,
    offset: reflect(offset, sign),
    parts:
      sign === 1
        ? parts
        : parts.map((part) => {
            const { rotation } = part;
            return {
              ...part,
              position: reflect(part.position, sign),
              ...(rotation && { rotation: [rotation[0], -rotation[1], -rotation[2]] }),
            };
          }),
  };
}

const legs = [
  {
    name: "Foreleg",
    hip: [0.34, -0.21, -0.38],
    knee: [0.3, -0.43, -0.23],
    toe: [-0.06, -0.33, -0.31],
  },
  {
    name: "Midleg",
    hip: [0.42, -0.31, -0.03],
    knee: [0.46, -0.38, -0.04],
    toe: [-0.04, -0.43, -0.25],
  },
  { name: "Hindleg", hip: [0.33, -0.31, 0.31], knee: [0.5, -0.36, 0.26], toe: [0.1, -0.38, -0.04] },
] as const;

const origin: Point = [0, 0, 0];
const antennaBend: Point = [0.25, 0.59, -0.08];
const antennaTip: Point = [0.42, 0.51, 0.06];

function sideJoints(side: Side): RigJoint[] {
  return [
    sided(side, "Forewing", "Thorax", [0.45, 0.02, -0.17], forewing),
    sided(side, "Hindwing", "Thorax", [0.42, -0.31, 0.29], hindwing),
    sided(
      side,
      "Antenna",
      "Head",
      [0.205, 0.225, -0.07],
      [stem(origin, antennaBend, 0.11, plum), bead(0.16, origin, amber)],
    ),
    sided(side, "AntennaFan", side.side + "Antenna", antennaBend, [
      stem(origin, [0.17, 0.28, 0.01], 0.095, amber),
      stem([0.17, 0.28, 0.01], antennaTip, 0.07, amber),
      stem([0.08, 0.13, 0], [0.34, 0.19, -0.075], 0.055, amber),
      stem([0.19, 0.3, 0.015], [0.45, 0.31, -0.025], 0.055, amber),
      bead(0.16, antennaTip, ivory, "Neon"),
    ]),
    ...legs.flatMap(({ name, hip, knee, toe }) => [
      sided(side, name, "Thorax", hip, [stem(origin, knee, 0.155, plum), bead(0.18, origin, ink)]),
      sided(side, name + "Tarsus", side.side + name, knee, [
        bead(0.15, origin, amber),
        stem(origin, toe, 0.092, ink),
        bead(0.112, toe, amber),
      ]),
    ]),
  ];
}

const hoverDuration = 3.6;
const hoverSteps = 48;

function hoverTrack(joint: string, pose: (phase: number) => Pose): Track {
  return {
    joint,
    keys: [
      ...Array.from({ length: hoverSteps }, (_, step) => {
        const progress = step / hoverSteps;
        return { time: progress * hoverDuration, ...pose(progress * 2 * Math.PI) };
      }),
      { time: hoverDuration, ...pose(0) },
    ],
  };
}

const hover: RigMotion = {
  name: "Lantern Drift",
  duration: hoverDuration,
  loop: true,
  tracks: [
    hoverTrack("Thorax", (phase) => ({
      position: [
        0.27 * Math.sin(phase),
        0.15 + 0.22 * Math.sin(phase - 0.35) + 0.06 * Math.sin(3 * phase),
        0.18 * Math.sin(phase + 0.5),
      ],
      rotation: [4 * Math.cos(phase + 0.3), 5 * Math.sin(phase - 0.3), -5 * Math.sin(phase)],
    })),
    hoverTrack("Head", (phase) => ({
      rotation: [-3 * Math.cos(phase + 0.3), 4 * Math.sin(phase + 0.4), 3 * Math.sin(phase - 0.4)],
    })),
    hoverTrack("Abdomen", (phase) => ({
      rotation: [
        8 * Math.sin(3 * phase - 0.9),
        5 * Math.cos(phase - 0.3),
        4 * Math.sin(phase - 0.5),
      ],
    })),
    hoverTrack("Lantern", (phase) => ({
      rotation: [10 * Math.sin(3 * phase - 1.6), 0, 5 * Math.sin(phase - 0.8)],
    })),
    ...sides.flatMap(({ side, sign }) => [
      hoverTrack(side + "Forewing", (phase) => {
        const beat = 3 * phase + sign * 0.09;
        return {
          rotation: [
            -7 + 7 * Math.sin(beat),
            sign * (-8 + 13 * Math.sin(beat - 0.5)),
            sign * (6 + 19 * Math.cos(beat)),
          ],
        };
      }),
      hoverTrack(side + "Hindwing", (phase) => {
        const beat = 3 * phase - 0.46 + sign * 0.09;
        return {
          rotation: [
            3 + 5 * Math.sin(beat),
            sign * (-5 + 13 * Math.sin(beat - 0.5)),
            sign * (1 + 16 * Math.cos(beat)),
          ],
        };
      }),
      hoverTrack(side + "Antenna", (phase) => ({
        rotation: [
          6 * Math.sin(3 * phase - 0.9),
          sign * 4 * Math.sin(phase),
          sign * (3 + 7 * Math.sin(phase + 0.2)),
        ],
      })),
      hoverTrack(side + "AntennaFan", (phase) => ({
        rotation: [9 * Math.sin(3 * phase - 1.4), 0, sign * 9 * Math.sin(phase - 0.2)],
      })),
      ...legs.flatMap(({ name }, index) => [
        hoverTrack(side + name, (phase) => ({
          rotation: [
            9 + 12 * Math.sin(3 * phase - index * 0.44 + sign * 0.28),
            0,
            sign * (5 + 4 * Math.sin(phase - index * 0.3)),
          ],
        })),
        hoverTrack(side + name + "Tarsus", (phase) => ({
          rotation: [-8 + 14 * Math.sin(3 * phase - index * 0.44 - 1 + sign * 0.28), 0, 0],
        })),
      ]),
    ]),
  ],
};

const saluteTimes = [0, 0.28, 0.75, 1.08, 1.54, 2.05, 2.6] as const;

function saluteTrack(
  joint: string,
  rotations: readonly Point[],
  positions?: readonly Point[],
): Track {
  return {
    joint,
    keys: rotations.map((rotation, index) => ({
      time: saluteTimes[index]!,
      rotation,
      ...(positions && { position: positions[index]! }),
    })),
  };
}

const salute: RigMotion = {
  name: "Lantern Salute",
  duration: saluteTimes[6],
  loop: false,
  tracks: [
    saluteTrack(
      "Thorax",
      [
        [0, 0, 0],
        [-4, 0, 0],
        [11, -6, 3],
        [12, 7, -3],
        [-9, 3, 2],
        [3, 0, 0],
        [0, 0, 0],
      ],
      [
        origin,
        [0, 0.12, 0.05],
        [0, -0.33, 0.1],
        [0.04, -0.33, -0.1],
        [0, 0.32, -0.12],
        [0, 0.08, 0],
        origin,
      ],
    ),
    saluteTrack("Head", [
      [0, 0, 0],
      [8, 0, 0],
      [-19, -9, 0],
      [-23, 10, 0],
      [9, 3, 4],
      [-2, 0, 0],
      origin,
    ]),
    saluteTrack("Abdomen", [
      [0, 0, 0],
      [0, 0, 0],
      [-17, 4, 0],
      [-22, -5, 0],
      [18, 0, 0],
      [3, 0, 0],
      origin,
    ]),
    saluteTrack("Lantern", [
      [0, 0, 0],
      [0, 0, 0],
      [18, 0, 0],
      [26, 0, 0],
      [-13, 0, 0],
      [4, 0, 0],
      origin,
    ]),
    ...sides.flatMap(({ side, sign }) => [
      saluteTrack(side + "Forewing", [
        origin,
        [-9, sign * 7, sign * 13],
        [16, sign * -66, sign * 17],
        [24, sign * -58, sign * 9],
        [-12, sign * 12, sign * 23],
        [5, sign * -7, sign * -5],
        origin,
      ]),
      saluteTrack(side + "Hindwing", [
        origin,
        [2, sign * 2, sign * 4],
        [4, sign * -47, sign * 3],
        [12, sign * -55, sign * 9],
        [-4, sign * 6, sign * 9],
        [3, sign * -4, sign * -6],
        origin,
      ]),
      saluteTrack(side + "Antenna", [
        origin,
        [-3, 0, sign * -5],
        [16, sign * 12, sign * 24],
        [21, sign * 17, sign * 29],
        [-14, 0, sign * -9],
        [3, 0, sign * 5],
        origin,
      ]),
      saluteTrack(side + "AntennaFan", [
        origin,
        [-3, 0, 0],
        [15, 0, sign * 17],
        [20, 0, sign * 23],
        [-12, 0, 0],
        [4, 0, 0],
        origin,
      ]),
      ...legs.flatMap(({ name }, index) => [
        saluteTrack(side + name, [
          origin,
          [0, 0, 0],
          [-27 + 6 * index, 0, sign * -18],
          [-30 + 8 * index, 0, sign * -12],
          [16, 0, sign * 8],
          [-3, 0, sign * 3],
          origin,
        ]),
        saluteTrack(side + name + "Tarsus", [
          origin,
          [4, 0, 0],
          [-19 + 5 * index, 0, 0],
          [-25 + 5 * index, 0, 0],
          [24, 0, 0],
          [4, 0, 0],
          origin,
        ]),
      ]),
    ]),
  ],
};

export const moth: RigModel = {
  version: 1,
  name: "Aureole Moth",
  rootHeight: 4.1,
  joints: [
    {
      name: "Thorax",
      parent: "HumanoidRootPart",
      offset: origin,
      parts: [
        bead(1.09, [0, 0, 0.075], plum),
        bead(0.91, [0, 0.2, -0.27], ink),
        bead(0.65, [0, 0.24, -0.56], amber),
        bead(0.49, [0, 0.33, -0.68], ivory),
        ...sides.flatMap(({ sign }) => [
          bead(0.39, [sign * 0.38, 0.12, -0.27], plum),
          bead(0.27, [sign * 0.36, 0.17, -0.49], amber),
          bead(0.18, [sign * 0.45, 0.16, -0.46], coral),
        ]),
      ],
    },
    {
      name: "Head",
      parent: "Thorax",
      offset: [0, 0.54, -0.64],
      parts: [
        bead(0.69, origin, plum),
        bead(0.45, [0, 0.09, -0.15], violet),
        bead(0.21, [0, 0.13, -0.34], amber),
        bead(0.11, [0, 0.143, -0.414], ivory, "Neon"),
        bead(0.18, [0, -0.21, -0.28], ink),
        ...sides.flatMap(({ sign }) => [
          bead(0.29, [sign * 0.245, -0.035, -0.245], teal),
          bead(0.23, [sign * 0.265, -0.035, -0.315], ink),
          bead(0.087, [sign * 0.283, 0.017, -0.41], mint, "Neon"),
        ]),
      ],
    },
    {
      name: "Abdomen",
      parent: "Thorax",
      offset: [0, -0.43, 0.23],
      parts: [
        bead(0.82, [0, -0.19, 0.12], ink),
        bead(0.75, [0, -0.43, 0.25], plum),
        bead(0.62, [0, -0.65, 0.37], ink),
        bead(0.2, [0, -0.45, -0.108], amber),
        bead(0.15, [0, -0.68, 0.07], coral),
      ],
    },
    {
      name: "Lantern",
      parent: "Abdomen",
      offset: [0, -0.75, 0.42],
      parts: [
        bead(0.51, [0, -0.12, 0.08], violet),
        bead(0.36, [0, -0.31, 0.15], plum),
        bead(0.28, [0, -0.42, 0.19], amber, "Neon"),
        bead(0.14, [0, -0.44, 0.093], ivory, "Neon"),
      ],
    },
    ...sides.flatMap(sideJoints),
  ],
  clips: [hover, salute],
};
