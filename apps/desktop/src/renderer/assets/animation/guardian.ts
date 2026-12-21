import type { RigJoint, RigModel, RigMotion, RigPart } from "@rofoundry/contracts";

type Vector = RigPart["position"];
type Track = RigMotion["tracks"][number];
type Key = Track["keys"][number];
type KeyRow = readonly [time: number, rotation: Vector, position?: Vector];
type Pose = Omit<Key, "time">;

const basalt = "#26343D";
const slate = "#43565C";
const jade = "#6E8986";
const limestone = "#A4B3A0";
const recess = "#15292E";
const bronze = "#B4794A";
const gold = "#E3AE68";
const jadeLight = "#33BA9D";
const mint = "#73FBD2";
const white = "#D0FFF0";

const zero: Vector = [0, 0, 0];
const rootHeight = 2.5;
const hipHeight = -0.05;
const legLength = 0.99;
const soleDepth = 0.47;

function block(
  color: string,
  size: Vector,
  position: Vector,
  rotation?: Vector,
  material: RigPart["material"] = "Slate",
): RigPart {
  return { shape: "Block", size, position, color, material, ...(rotation && { rotation }) };
}

function inlay(color: string, size: Vector, position: Vector, rotation?: Vector): RigPart {
  return block(color, size, position, rotation, "Metal");
}

function light(color: string, size: Vector, position: Vector, rotation?: Vector): RigPart {
  return block(color, size, position, rotation, "Neon");
}

function lens(
  color: string,
  thickness: number,
  diameter: number,
  z: number,
  material: RigPart["material"],
): RigPart {
  return {
    shape: "Cylinder",
    size: [thickness, diameter, diameter],
    position: [0, 0, z],
    rotation: [0, 90, 0],
    color,
    ...(material && { material }),
  };
}

const sides = [
  { name: "Left", sign: -1 },
  { name: "Right", sign: 1 },
] as const;
type Side = (typeof sides)[number];

function reflectPosition([x, y, z]: Vector, { sign }: Side): Vector {
  return [x * sign, y, z];
}

function reflectRotation([x, y, z]: Vector, { sign }: Side): Vector {
  return [x, y * sign, z * sign];
}

function reflectPart(part: RigPart, side: Side): RigPart {
  return {
    ...part,
    position: reflectPosition(part.position, side),
    ...(part.rotation && { rotation: reflectRotation(part.rotation, side) }),
  };
}

function limbJoints(side: Side): RigJoint[] {
  const { name, sign } = side;
  const shoulderCrown =
    sign === -1
      ? [
          block(jade, [0.63, 0.68, 0.99], [0.38, 0.39, -0.04], [3, 10, -14]),
          block(limestone, [0.44, 0.21, 0.87], [0.44, 0.76, -0.05], [3, 10, -14]),
          inlay(gold, [0.16, 0.31, 0.12], [0.42, 0.47, -0.56], [0, 0, -14]),
        ]
      : [
          block(jade, [1.32, 0.38, 1.14], [0.13, 0.41, 0.14], [-8, -16, -12]),
          block(limestone, [0.94, 0.14, 0.84], [0.14, 0.64, 0.15], [-8, -16, -12]),
          block(basalt, [0.22, 0.15, 0.35], [0.41, 0.57, -0.12], [-8, -16, -12]),
        ];
  const joints: RigJoint[] = [
    {
      name: `${name}Pauldron`,
      parent: "Chest",
      offset: [2.96, 2.51, 0.06],
      parts: [
        block(basalt, [2.03, 0.55, 1.75], [0, 0, 0], [1, -8, -13]),
        block(slate, [1.73, 0.41, 1.67], [0.03, 0.21, -0.03], [1, -8, -13]),
        block(jade, [1.04, 0.36, 1.28], [0.75, -0.06, 0.02], [0, 4, -26]),
        block(slate, [0.44, 0.29, 1.17], [1.18, -0.25, 0.04], [2, 4, -36]),
        block(limestone, [0.74, 0.14, 0.45], [-0.4, 0.37, -0.54], [1, -8, -13]),
        inlay(bronze, [1.52, 0.13, 0.2], [0.02, -0.14, -0.9], [1, -7, -13]),
        light(jadeLight, [0.75, 0.09, 0.14], [-0.02, -0.3, -0.69], [1, -7, -13]),
        block(slate, [0.52, 0.29, 1.18], [-0.53, -0.37, 0.04], [0, -7, 17]),
        ...shoulderCrown,
      ],
    },
    {
      name: `${name}UpperArm`,
      parent: "Chest",
      offset: [2.12, 1.41, 0.03],
      parts: [
        block(basalt, [0.91, 1.39, 0.98], [0.02, -0.63, 0]),
        block(slate, [1.19, 0.78, 1.12], [0.09, -0.55, 0.05], [6, 9, -12]),
        block(jade, [0.48, 0.82, 0.68], [0.5, -0.49, -0.08], [9, 0, -12]),
        inlay(bronze, [0.61, 0.11, 0.63], [0.12, -1.13, -0.27], [0, 0, -8]),
        light(jadeLight, [0.36, 0.08, 0.15], [0.08, -0.88, -0.53], [0, 0, -8]),
      ],
    },
    {
      name: `${name}Forearm`,
      parent: `${name}UpperArm`,
      offset: [0, -1.47, 0],
      parts: [
        block(basalt, [1.21, 1.34, 1.29], [0, -0.68, 0]),
        block(slate, [1.51, 0.92, 1.35], [0.16, -0.83, 0.04], [1, -5, -7]),
        block(jade, [0.97, 0.99, 0.54], [0.24, -0.67, -0.53], [5, -12, -13]),
        block(limestone, [0.83, 0.27, 0.49], [0.19, -0.28, -0.5], [5, -12, -13]),
        block(jade, [0.34, 0.78, 0.82], [0.85, -0.85, 0.07], [0, 11, -9]),
        inlay(bronze, [1.31, 0.14, 1.3], [0.1, -1.22, 0.01], [0, -7, -7]),
        inlay(gold, [0.15, 0.67, 0.1], [0.29, -0.68, -0.847], [0, 0, -13]),
        light(mint, [0.083, 0.41, 0.105], [0.06, -0.71, -0.828], [0, 0, -13]),
        block(slate, [0.84, 0.45, 0.41], [0, -0.51, 0.64], [-7, 9, -12]),
      ],
    },
    {
      name: `${name}Fist`,
      parent: `${name}Forearm`,
      offset: [0, -1.43, 0],
      parts: [
        block(basalt, [1.44, 0.92, 1.36], [0.06, -0.39, -0.04]),
        block(slate, [1.49, 0.63, 1.14], [0.16, -0.39, 0.15], [0, -8, -5]),
        block(jade, [0.91, 0.55, 0.52], [0.19, -0.37, 0.57], [-7, -8, -8]),
        block(limestone, [0.32, 0.54, 0.38], [0.59, -0.51, -0.66], [0, -8, -4]),
        block(jade, [0.36, 0.58, 0.42], [0.19, -0.55, -0.71]),
        block(jade, [0.34, 0.5, 0.37], [-0.21, -0.54, -0.66]),
        block(slate, [0.43, 0.55, 0.56], [-0.62, -0.26, -0.3], [5, 0, 19]),
        inlay(gold, [0.74, 0.09, 0.14], [0.24, -0.13, -0.755], [0, 0, -4]),
      ],
    },
    {
      name: `${name}Thigh`,
      parent: "Pelvis",
      offset: [0.83, hipHeight, 0],
      parts: [
        block(basalt, [1.03, 0.92, 0.95], [0, -0.44, 0]),
        block(slate, [1.14, 0.64, 0.58], [0.11, -0.48, -0.35], [8, 0, -11]),
        block(jade, [0.49, 0.54, 0.42], [0.53, -0.42, 0.05], [0, 8, -9]),
        inlay(bronze, [0.37, 0.12, 0.16], [0.17, -0.42, -0.67], [8, 0, -11]),
      ],
    },
    {
      name: `${name}Shin`,
      parent: `${name}Thigh`,
      offset: [0, -legLength, 0],
      parts: [
        block(basalt, [0.91, 0.96, 0.79], [0, -0.48, 0.03]),
        block(slate, [1.13, 0.67, 0.94], [0.07, -0.44, -0.01], [-4, 5, -10]),
        block(jade, [0.77, 0.55, 0.44], [0.13, -0.24, -0.43], [-8, 7, -12]),
        block(limestone, [0.46, 0.26, 0.3], [0.25, -0.02, -0.55], [-8, 7, -12]),
        light(jadeLight, [0.1, 0.26, 0.09], [0.13, -0.24, -0.665], [0, 0, -12]),
      ],
    },
    {
      name: `${name}Foot`,
      parent: `${name}Shin`,
      offset: [0, -legLength, 0],
      parts: [
        block(basalt, [1.28, 0.2, 1.52], [0.01, 0.1 - soleDepth, -0.25]),
        block(slate, [1.22, 0.34, 1.46], [0.02, -0.16, -0.23]),
        block(jade, [0.64, 0.26, 0.61], [0.26, -0.15, -0.73], [0, -7, 0]),
        block(limestone, [0.44, 0.25, 0.57], [-0.28, -0.14, -0.71], [0, 5, 0]),
        inlay(bronze, [0.63, 0.12, 0.19], [0.09, 0.005, -0.61], [0, -5, 0]),
      ],
    },
  ];

  return joints.map(({ name: jointName, parent, offset, parts }) => ({
    name: jointName,
    parent,
    offset: reflectPosition(offset, side),
    parts: parts.map((part) => reflectPart(part, side)),
  }));
}

const joints: RigJoint[] = [
  {
    name: "Pelvis",
    parent: "HumanoidRootPart",
    offset: zero,
    parts: [
      block(basalt, [2.26, 0.61, 1.3], [0, 0.1, 0.03]),
      block(slate, [2, 0.43, 1.49], [0, 0.31, 0.02]),
      inlay(bronze, [1.67, 0.13, 1.24], [0, 0.4, -0.16]),
      block(jade, [0.52, 0.64, 0.46], [0, -0.03, -0.66], [-10, 0, 0]),
      light(jadeLight, [0.18, 0.27, 0.08], [0, 0.06, -0.92], [-10, 0, 0]),
    ],
  },
  {
    name: "Chest",
    parent: "Pelvis",
    offset: [0, 0.52, 0],
    parts: [
      block(basalt, [2.96, 1.53, 1.63], [0, 1.06, 0.04]),
      block(slate, [2.15, 0.66, 1.47], [0, 0.31, 0.03], [-5, 0, 0]),
      block(jade, [2.38, 0.39, 1.56], [0, 1.91, 0.04], [3, 0, 0]),
      block(slate, [0.76, 1.32, 0.53], [0, 1.19, 0.8]),
      block(basalt, [0.41, 1.36, 0.37], [0, 1.24, 1.12]),
      inlay(bronze, [0.58, 0.16, 0.28], [0, 0.75, 1.23]),
      light(jadeLight, [0.12, 0.49, 0.14], [0, 1.37, 1.32]),
      ...sides.flatMap((side) =>
        [
          block(slate, [0.79, 1.46, 1.42], [1.32, 1.16, -0.04], [-4, -11, -15]),
          block(jade, [0.81, 0.48, 0.67], [1.25, 1.62, -0.65], [-4, -16, -14]),
          block(limestone, [0.72, 0.19, 0.46], [1.24, 1.84, -0.66], [-4, -16, -14]),
          block(jade, [0.55, 0.86, 0.36], [1.17, 0.78, -0.75], [-4, -11, -19]),
          inlay(bronze, [0.87, 0.13, 0.22], [0.68, 0.44, -0.803], [4, -11, 20]),
          light(jadeLight, [0.12, 0.45, 0.16], [1.21, 0.81, -0.94], [-4, -11, -19]),
          block(jade, [0.54, 0.86, 0.38], [1.02, 1.31, 0.83], [7, 12, -21]),
          inlay(bronze, [0.37, 0.13, 0.21], [0.93, 1.04, 1.02], [0, 10, -21]),
        ].map((part) => reflectPart(part, side)),
      ),
    ],
  },
  {
    name: "Core",
    parent: "Chest",
    offset: [0, 1.17, -0.86],
    parts: [
      block(recess, [1.39, 1.39, 0.37], [0, 0, -0.02], [0, 0, 45]),
      lens(bronze, 0.22, 1.49, -0.21, "Metal"),
      lens(gold, 0.09, 1.27, -0.344, "Metal"),
      lens(recess, 0.11, 1.09, -0.37, "Slate"),
      lens(jadeLight, 0.12, 0.87, -0.409, "Neon"),
      light(mint, [0.52, 0.52, 0.13], [0, 0, -0.474], [0, 0, 45]),
      light(white, [0.19, 0.19, 0.1], [0, 0, -0.559], [0, 0, 45]),
      ...sides.flatMap((side) =>
        [
          inlay(gold, [0.17, 0.36, 0.2], [0.64, 0, -0.267]),
          light(mint, [0.11, 0.085, 0.14], [0.64, 0, -0.377]),
        ].map((part) => reflectPart(part, side)),
      ),
    ],
  },
  {
    name: "Head",
    parent: "Chest",
    offset: [0, 2.06, -0.13],
    parts: [
      block(recess, [0.63, 0.37, 0.71], [0, 0.07, 0.04]),
      block(basalt, [1.45, 0.91, 1.17], [0, 0.59, 0.03]),
      block(slate, [1.19, 0.38, 1.08], [0, 0.98, 0.08], [-10, 0, 0]),
      block(jade, [0.52, 0.3, 1.02], [0, 1.15, 0.07], [-13, 0, 0]),
      block(slate, [0.91, 0.28, 0.54], [0, 0.22, -0.44], [9, 0, 0]),
      inlay(bronze, [0.51, 0.105, 0.2], [0, 0.29, -0.73], [9, 0, 0]),
      light(jadeLight, [0.14, 0.2, 0.09], [0, 0.95, -0.593], [0, 0, 45]),
      ...sides.flatMap((side) =>
        [
          block(jade, [0.3, 0.87, 0.91], [0.63, 0.62, 0.024], [0, 10, -12]),
          block(limestone, [0.3, 0.53, 0.65], [0.62, 0.91, -0.11], [-8, 10, -16]),
          block(recess, [0.58, 0.29, 0.14], [0.31, 0.64, -0.59], [0, -8, 10]),
          light(mint, [0.37, 0.105, 0.084], [0.28, 0.626, -0.68], [0, -8, 10]),
          block(jade, [0.57, 0.16, 0.31], [0.31, 0.782, -0.58], [0, -8, 13]),
        ].map((part) => reflectPart(part, side)),
      ),
    ],
  },
  ...sides.flatMap(limbJoints),
];

const idleDuration = 4.8;
const idleSteps = 16;

function hover(joint: string, move: (sway: number, lift: number) => Pose, phase = 0): Track {
  return {
    joint,
    keys: Array.from({ length: idleSteps + 1 }, (_, step) => {
      const angle = ((step % idleSteps) / idleSteps + phase) * Math.PI * 2;
      return { time: (step * idleDuration) / idleSteps, ...move(Math.sin(angle), Math.cos(angle)) };
    }),
  };
}

function hoverLimbs(side: Side): Track[] {
  const { name, sign } = side;
  const phase = sign === -1 ? 0.31 : -0.07;
  return [
    hover(
      `${name}Pauldron`,
      (sway, lift) => ({
        rotation: reflectRotation([6 * sway, 6 * lift, -6 + 8 * lift], side),
        position: reflectPosition([0.16 + 0.2 * sway, 0.19 * lift, 0.14 * sway], side),
      }),
      phase,
    ),
    hover(
      `${name}UpperArm`,
      (sway, lift) => ({
        rotation: reflectRotation([15 + 11 * sway, 6 * lift, 11 + 5 * lift], side),
      }),
      phase - 0.1,
    ),
    hover(
      `${name}Forearm`,
      (sway, lift) => ({
        rotation: reflectRotation([18 + 10 * lift, 4 * sway, -8 + 4 * sway], side),
      }),
      phase - 0.22,
    ),
    hover(
      `${name}Fist`,
      (sway, lift) => ({
        rotation: reflectRotation([-9 + 6 * sway, 5 * lift, 4 * lift], side),
      }),
      phase - 0.28,
    ),
    hover(
      `${name}Thigh`,
      (sway, lift) => ({
        rotation: reflectRotation([6 + 9 * sway, -5 * lift, 4 + 3 * lift], side),
      }),
      phase - 0.28,
    ),
    hover(`${name}Shin`, (sway) => ({ rotation: [-17 + 10 * sway, 0, 0] }), phase - 0.4),
    hover(
      `${name}Foot`,
      (sway, lift) => ({
        rotation: reflectRotation([-11 + 8 * sway, 5 * lift, 2 * lift], side),
      }),
      phase - 0.5,
    ),
  ];
}

const idle: RigMotion = {
  name: "Ember Drift",
  duration: idleDuration,
  loop: true,
  tracks: [
    hover("Pelvis", (sway, lift) => ({
      position: [0.14 * sway, 1.12 + 0.28 * sway, 0.085 * lift],
      rotation: [2 * lift, 8 * sway - 6, 3 * sway],
    })),
    hover("Chest", (sway, lift) => ({ rotation: [3 + 4 * lift, 5 * lift, -5 * sway] }), 0.1),
    hover("Head", (sway, lift) => ({ rotation: [-4 * lift, -9 * sway, 4 * sway] }), 0.19),
    hover(
      "Core",
      (sway, lift) => ({
        rotation: [0, 0, 18 + 27 * sway],
        position: [0, 0, -0.07 - 0.06 * lift],
      }),
      0.13,
    ),
    ...sides.flatMap(hoverLimbs),
  ],
};

const slamDuration = 3.6;
const impact = 1.54;
const hold = 1.65;

function fromHover(joint: string, rows: readonly KeyRow[], side?: Side): Track {
  const first = idle.tracks.find((track) => track.joint === joint)!.keys[0]!;
  return {
    joint,
    keys: [
      first,
      ...rows.map(([time, rotation, position]): Key => ({
        time,
        rotation: side ? reflectRotation(rotation, side) : rotation,
        ...(position && { position: side ? reflectPosition(position, side) : position }),
      })),
      { ...first, time: slamDuration },
    ],
  };
}

const landing = 0.51;
const liftOff = 2.59;
const impactSink = -0.675;
const plantedHeights = [
  [landing, 0],
  [0.67, -0.24],
  [0.82, -0.36],
  [1.08, -0.15],
  [1.29, -0.13],
  [1.42, -0.38],
  [impact, impactSink],
  [hold, impactSink],
  [1.79, -0.64],
  [1.96, -0.47],
  [2.14, -0.33],
  [2.32, -0.19],
  [liftOff, 0],
] as const;

// Equal link lengths let the knee bend forward while the ankle stays under the hip.
// Bake substeps during load and release so the soles stay level between viewer keys.
const stance = plantedHeights.flatMap(([time, height], index) => {
  const next = plantedHeights[index + 1];
  const samples = next && next[1] !== height ? 6 : 1;
  const startBend = Math.acos(1 + height / (2 * legLength));
  const endBend = next ? Math.acos(1 + next[1] / (2 * legLength)) : startBend;
  return Array.from({ length: samples }, (_, step) => {
    const fraction = step / samples;
    const bend = startBend + (endBend - startBend) * fraction;
    return {
      time: time + ((next?.[0] ?? time) - time) * fraction,
      y: 2 * legLength * (Math.cos(bend) - 1),
      bend: bend * (180 / Math.PI),
    };
  });
});

function slamLimbs(side: Side): Track[] {
  const { name, sign } = side;
  const release = sign === -1 ? 1.76 : 1.84;
  return [
    fromHover(
      `${name}Pauldron`,
      [
        [0.48, [9, -10, -14], [0.25, -0.15, -0.04]],
        [0.82, [-3, -11, -25], [0.64, -0.02, 0.32]],
        [1.08, [-17, -14, 4], [1.46, 0.3, 0.91]],
        [1.15, [-20, -14, 8], [1.46, 0.42, 0.91]],
        [1.31, [-27, -6, 12], [1.27, 0.49, 0.83]],
        [1.49, [5, 2, -15], [0.9, 0.52, 0.31]],
        [1.61, [23, 8, -27], [0.8, -0.21, -0.15]],
        [1.78, [-6, -6, 7], [0.65, 0.3, 0.13]],
        [2.04, [7, 4, -13], [0.24, -0.01, 0.04]],
        [2.57, [-3, -5, -4], [0.17, 0.13, 0.07]],
        [3.19, [7, -2, -9], [0.12, -0.04, 0.03]],
      ],
      side,
    ),
    fromHover(
      `${name}UpperArm`,
      [
        [0.51, [-14, 0, 15]],
        [0.72, [-19, -8, 21]],
        [0.88, [48, -7, 29]],
        [1.08, [135, -3, 19]],
        [1.29, [145, 0, 11]],
        [1.42, [112, 0, 7]],
        [impact, [39, 0, 0]],
        [hold, [39, 0, 0]],
        [release, [39, 0, 0]],
        [1.98, [48, 1, 7]],
        [2.22, [24, 5, 13]],
        [2.63, [7, -1, 14]],
        [3.11, [19, 1, 9]],
      ],
      side,
    ),
    fromHover(
      `${name}Forearm`,
      [
        [0.51, [18, 4, -9]],
        [0.79, [29, 0, -13]],
        [1.08, [29, 3, -7]],
        [1.29, [23, 0, -5]],
        [1.42, [11, 0, -1]],
        [impact, [1, 0, 0]],
        [hold, [1, 0, 0]],
        [release, [5, 0, 0]],
        [1.98, [23, 4, -7]],
        [2.24, [26, 7, -4]],
        [2.7, [11, -1, -7]],
        [3.14, [20, 1, -4]],
      ],
      side,
    ),
    fromHover(
      `${name}Fist`,
      [
        [0.51, [-4, 0, 4]],
        [0.8, [-18, 1, 6]],
        [1.18, [-12, 0, 2]],
        [1.42, [-16, 0, 0]],
        [impact, [-16, 0, 0]],
        [hold, [-16, 0, 0]],
        [release, [-17, 0, 0]],
        [2.02, [-17, 2, 4]],
        [2.36, [-5, 0, 0]],
        [3.11, [-10, 3, 2]],
      ],
      side,
    ),
    fromHover(
      `${name}Thigh`,
      [
        [0.24, [5, 0, 2]],
        ...stance.map(({ time, bend }): KeyRow => [time, [bend, 0, 0]]),
        [2.86, [9, -3, 3]],
        [3.13, [13, -4, 5]],
      ],
      side,
    ),
    fromHover(
      `${name}Shin`,
      [
        [0.24, [-11, 0, 0]],
        ...stance.map(({ time, bend }): KeyRow => [time, [-2 * bend, 0, 0]]),
        [2.88, [-17, 0, 0]],
        [3.24, [-20, 0, 0]],
      ],
      side,
    ),
    fromHover(
      `${name}Foot`,
      [
        [0.25, [2, 0, 0]],
        ...stance.map(({ time, bend }): KeyRow => [time, [bend, 0, 0]]),
        [2.86, [-8, 0, 3]],
        [3.28, [-12, -1, 4]],
      ],
      side,
    ),
  ];
}

const slam: RigMotion = {
  name: "Ground Slam",
  duration: slamDuration,
  loop: false,
  tracks: [
    fromHover("Pelvis", [
      [0.19, [3, -3, 1], [0, 0.86, 0.08]],
      [0.39, zero, [0, 0.29, 0]],
      ...stance.map(({ time, y }): KeyRow => [time, zero, [0, y, 0]]),
      [2.78, [1, -2, 0], [0, 0.38, 0]],
      [3.08, [2, -5, 2], [-0.09, 1.04, 0.03]],
      [3.31, [2, -6, 1], [-0.05, 0.88, 0.06]],
    ]),
    fromHover("Chest", [
      [0.51, [-6, -1, 1]],
      [0.74, [-12, -7, 4]],
      [0.92, [3, -4, 1]],
      [1.12, [12, 0, 0]],
      [1.29, [13, 0, 0]],
      [1.42, [-5, 0, 0]],
      [impact, [-24, 0, 0]],
      [hold, [-24, 0, 0]],
      [1.82, [-22, 0, 0]],
      [2.03, [-14, 3, -3]],
      [2.36, [2, 0, -2]],
      [2.85, [7, 3, 2]],
      [3.23, [4, 7, -1]],
    ]),
    fromHover("Head", [
      [0.46, [8, -3, -5]],
      [0.76, [-7, -5, -3]],
      [1.12, [-10, 0, 1]],
      [1.37, [12, 0, 0]],
      [1.58, [-3, 0, 0]],
      [1.71, [8, -1, 0]],
      [2.09, [4, 4, 2]],
      [2.67, [-7, 4, 2]],
      [3.27, [-2, -7, 4]],
    ]),
    fromHover("Core", [
      [0.53, [0, 0, 19], [0, 0, -0.05]],
      [0.88, [0, 0, 7], [0, 0, 0.02]],
      [1.29, [0, 0, 52], [0, 0, -0.16]],
      [impact, [0, 0, 117], [0, 0, -0.25]],
      [1.7, [0, 0, 135], [0, 0, -0.12]],
      [2.06, [0, 0, 110], [0, 0, 0.02]],
      [2.68, [0, 0, 41], [0, 0, -0.06]],
      [3.21, [0, 0, 32], [0, 0, -0.12]],
    ]),
    ...sides.flatMap(slamLimbs),
  ],
};

export const guardian: RigModel = {
  version: 1,
  name: "Cairn Warden",
  rootHeight,
  joints,
  clips: [idle, slam],
};
