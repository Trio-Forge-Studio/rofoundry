import {
  animationParts,
  type AnimationClip,
  type AnimationJoint,
  type AnimationTrack,
  type RigModel,
  type RigMotion,
  type RigPart,
} from "@rofoundry/contracts";
import { Matrix4, Vector3 } from "three";
import { expect, expectTypeOf, it } from "vitest";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { createSampler, partFrame, skeleton, type SampledBone } from "@rofoundry/contracts/motion";

const clip = (rig: AnimationClip["rig"], ...tracks: AnimationTrack[]): AnimationClip => ({
  version: 1,
  name: "Skeleton test",
  rig,
  duration: 3,
  loop: true,
  tracks,
});

function expectVector(vector: Vector3, x: number, y: number, z: number) {
  expect(vector.x).toBeCloseTo(x, 10);
  expect(vector.y).toBeCloseTo(y, 10);
  expect(vector.z).toBeCloseTo(z, 10);
}

function expectMatrix(matrix: Matrix4, expected: Matrix4) {
  matrix.elements.forEach((value, index) => {
    expect(value).toBeCloseTo(expected.elements[index]!, 10);
  });
}

it.each(["R6", "R15"] as const)(
  "builds a parent-first %s skeleton resting on the ground",
  (rig) => {
    const bones = skeleton(rig);
    const frame = createSampler(
      clip(rig, { joint: "Head", keys: [{ time: 0, rotation: [0, 0, 0] }] }),
    )(0);
    expectTypeOf(frame).toEqualTypeOf<ReadonlyMap<AnimationJoint, SampledBone>>();
    expect(bones.map(({ joint }) => joint)).toEqual(animationParts[rig]);
    expect([...frame.keys()]).toEqual(animationParts[rig]);
    const seen = new Set<string>(["HumanoidRootPart"]);
    for (const bone of bones) {
      expect(seen.has(bone.parent)).toBe(true);
      seen.add(bone.joint);

      const { world, motor } = frame.get(bone.joint)!;
      expectMatrix(motor, new Matrix4());
      expectVector(new Vector3(0, 0, -1).transformDirection(world), 0, 0, -1);
      const sole = rig === "R6" ? bone.joint.endsWith(" Leg") : bone.joint.endsWith("Foot");
      if (sole) {
        expect(new Vector3(0, -bone.size.y / 2, 0).applyMatrix4(world).y).toBeCloseTo(0, 10);
      }
    }
  },
);

it("applies a parent pose before untracked and tracked descendants at standard R15 pivots", () => {
  const frame = createSampler(
    clip(
      "R15",
      { joint: "RightHand", keys: [{ time: 0, position: [0, -0.25, 0], rotation: [0, 0, 0] }] },
      { joint: "RightUpperArm", keys: [{ time: 0, position: [0, 0.25, 0], rotation: [90, 0, 0] }] },
    ),
  )(2);
  const shoulder = frame.get("RightUpperArm")!;
  const elbow = frame.get("RightLowerArm")!;
  const wrist = frame.get("RightHand")!;

  expectVector(shoulder.pivot, 0.9716, 4.289, 0);
  expectVector(elbow.pivot, 1.4721, 4.289, -0.7739);
  expectMatrix(elbow.motor, new Matrix4());
  expectVector(wrist.pivot, 1.4721, 4.289, -1.8308);
  expectVector(new Vector3().setFromMatrixPosition(wrist.world), 1.4721, 4.289, -1.9624);
  expectMatrix(wrist.motor, new Matrix4().makeTranslation(0, -0.25, 0));
});

it("samples independent track times and clamps both ends even for a looping clip", () => {
  const sample = createSampler(
    clip(
      "R15",
      {
        joint: "LowerTorso",
        keys: [
          { time: 0.5, position: [4, 0, 0], rotation: [0, 0, 0] },
          { time: 1.5, rotation: [0, 0, 0] },
          { time: 3, position: [1, 2, 3], rotation: [0, 90, 0] },
        ],
      },
      {
        joint: "Head",
        keys: [
          { time: 0.25, rotation: [0, 0, 0] },
          { time: 2, position: [0, 7, 0], rotation: [0, 0, 0] },
        ],
      },
    ),
  );

  expectMatrix(sample(-1).get("LowerTorso")!.motor, new Matrix4().makeTranslation(4, 0, 0));
  expectMatrix(sample(0).get("Head")!.motor, new Matrix4());
  const middle = sample(1.125);
  expectMatrix(middle.get("LowerTorso")!.motor, new Matrix4().makeTranslation(1.5, 0, 0));
  expectMatrix(middle.get("Head")!.motor, new Matrix4().makeTranslation(0, 3.5, 0));
  expectMatrix(sample(1.5).get("LowerTorso")!.motor, new Matrix4());

  const last = sample(3);
  expectMatrix(
    last.get("LowerTorso")!.motor,
    new Matrix4().makeRotationY(Math.PI / 2).setPosition(1, 2, 3),
  );
  expectMatrix(last.get("Head")!.motor, new Matrix4().makeTranslation(0, 7, 0));
  expect(sample(4)).toEqual(last);
  expectMatrix(middle.get("Head")!.motor, new Matrix4().makeTranslation(0, 3.5, 0));
  expect(sample(1.125)).toEqual(middle);
});

it("slerps on the shortest arc and composes authored angles in XYZ order", () => {
  const sample = createSampler(
    clip(
      "R15",
      {
        joint: "Head",
        keys: [
          { time: 0, rotation: [0, 120, 0] },
          { time: 2, rotation: [0, -120, 0] },
        ],
      },
      { joint: "UpperTorso", keys: [{ time: 0, rotation: [90, 90, 90] }] },
    ),
  );
  const frame = sample(0.5);
  expectMatrix(frame.get("Head")!.motor, new Matrix4().makeRotationY((150 * Math.PI) / 180));
  const torso = frame.get("UpperTorso")!.motor;
  expectVector(new Vector3(0, 0, 1).transformDirection(torso), 1, 0, 0);
  expectVector(new Vector3(1, 0, 0).transformDirection(torso), 0, 0, 1);
});

it.each([
  {
    joint: "Right Arm",
    motor: new Matrix4().makeRotationZ(Math.PI / 2).setPosition(-3, 2, 1),
    pivot: [2, 5.5, 3],
    center: [2.5, 5.5, 2.5],
  },
  {
    joint: "Left Leg",
    motor: new Matrix4().makeRotationZ(-Math.PI / 2).setPosition(3, 2, -1),
    pivot: [0, 4, 3],
    center: [0.5, 4, 2],
  },
  {
    joint: "Head",
    motor: new Matrix4().makeRotationX(-Math.PI / 2).setPosition(-1, 3, 2),
    pivot: [1, 6, 3],
    center: [1, 6, 3.5],
  },
  {
    joint: "Torso",
    motor: new Matrix4().makeRotationX(-Math.PI / 2).setPosition(-1, 3, 2),
    pivot: [1, 5, 3],
    center: [1, 5, 3],
  },
] as const)(
  "conjugates the R6 $joint pose into its Motor6D bind frame",
  ({ joint, motor, pivot, center }) => {
    const sample = createSampler(
      clip("R6", { joint, keys: [{ time: 1, position: [1, 2, 3], rotation: [90, 0, 0] }] }),
    );
    const pose = sample(0).get(joint)!;
    expectMatrix(pose.motor, motor);
    expectVector(pose.pivot, pivot[0], pivot[1], pivot[2]);
    expectMatrix(
      pose.world,
      new Matrix4().makeRotationX(Math.PI / 2).setPosition(center[0], center[1], center[2]),
    );
  },
);

const jaw: RigPart = {
  shape: "Block",
  size: [1, 2, 3],
  position: [1, 2, -1],
  rotation: [90, 90, 0],
  color: "#123456",
};
const sensor: RigPart = {
  shape: "Ball",
  size: [1, 1, 1],
  position: [-1, 0, 1],
  color: "#CDEFAB",
};
const extend: RigMotion = {
  name: "Extend",
  duration: 3,
  loop: true,
  tracks: [
    {
      joint: "Gripper",
      keys: [
        { time: 0.5, rotation: [90, 90, 90] },
        { time: 2.5, position: [0, 4, 0], rotation: [90, 90, 90] },
      ],
    },
    {
      joint: "Chassis",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 2, position: [2, 0, 0], rotation: [0, 0, 180] },
      ],
    },
  ],
};
const crane: RigModel = {
  version: 1,
  name: "Crane",
  rootHeight: 5,
  joints: [
    { name: "Chassis", parent: "HumanoidRootPart", offset: [1, 2, -1], parts: [] },
    { name: "Boom", parent: "Chassis", offset: [2, 0, 0], parts: [] },
    { name: "Gripper", parent: "Boom", offset: [0, 2, 1], parts: [jaw, sensor] },
    { name: "Counterweight", parent: "HumanoidRootPart", offset: [-2, 1, 3], parts: [] },
  ],
  clips: [extend],
};

it("places every custom joint at its bind pivot with an identity motor", () => {
  const bindClip = rigPlayback(crane);
  const bind = createSampler(bindClip)(0);
  expectTypeOf(bind).toEqualTypeOf<ReadonlyMap<string, SampledBone>>();
  expect([...bind.keys()]).toEqual(["Chassis", "Boom", "Gripper", "Counterweight"]);
  const positions = [
    ["Chassis", 1, 7, -1],
    ["Boom", 3, 7, -1],
    ["Gripper", 3, 9, 0],
    ["Counterweight", -2, 6, 3],
  ] as const;
  for (const [name, x, y, z] of positions) {
    const { world, motor, pivot } = bind.get(name)!;
    expectVector(pivot, x, y, z);
    expectMatrix(world, new Matrix4().makeTranslation(x, y, z));
    expectMatrix(motor, new Matrix4());
  }
  expect(createSampler({ ...bindClip, tracks: extend.tracks })(1)).toEqual(bind);
});

it("samples independent custom tracks through an untracked hinge and preserves local motors", () => {
  const sample = createSampler(rigPlayback(crane, extend));
  const middle = sample(1);
  const chassis = middle.get("Chassis")!;
  const boom = middle.get("Boom")!;
  const gripper = middle.get("Gripper")!;

  expectMatrix(chassis.motor, new Matrix4().makeRotationZ(Math.PI / 2).setPosition(1, 0, 0));
  expectVector(chassis.pivot, 2, 7, -1);
  expectMatrix(boom.motor, new Matrix4());
  expectVector(boom.pivot, 2, 9, -1);
  expectMatrix(
    gripper.motor,
    new Matrix4()
      .makeBasis(new Vector3(0, 0, 1), new Vector3(0, -1, 0), new Vector3(1, 0, 0))
      .setPosition(0, 1, 0),
  );
  expectVector(gripper.pivot, -1, 9, 0);
  expectMatrix(
    gripper.world,
    new Matrix4()
      .makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0))
      .setPosition(-1, 9, 0),
  );
  expectVector(middle.get("Counterweight")!.pivot, -2, 6, 3);

  const first = sample(0);
  expectVector(first.get("Gripper")!.pivot, 3, 9, 0);
  expectVector(new Vector3(1, 0, 0).transformDirection(first.get("Gripper")!.motor), 0, 0, 1);
  expect(sample(-1)).toEqual(first);
  const last = sample(3);
  expectVector(last.get("Gripper")!.pivot, 1, 1, 0);
  expect(sample(4)).toEqual(last);
  expect(sample(1)).toEqual(middle);
});

it("keeps offset parts rigid while composing their local and animated frames", () => {
  const jawLocal = partFrame(jaw);
  const sensorLocal = partFrame(sensor);
  expectMatrix(
    jawLocal,
    new Matrix4()
      .makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0))
      .setPosition(1, 2, -1),
  );
  expectMatrix(sensorLocal, new Matrix4().makeTranslation(-1, 0, 1));

  const gripper = createSampler(rigPlayback(crane, extend))(1).get("Gripper")!;
  const jawWorld = gripper.world.clone().multiply(jawLocal);
  const sensorWorld = gripper.world.clone().multiply(sensorLocal);
  expectMatrix(jawWorld, new Matrix4().makeTranslation(1, 8, 1));
  expectVector(new Vector3().setFromMatrixPosition(sensorWorld), -1, 10, -1);
  expect(
    new Vector3()
      .setFromMatrixPosition(jawWorld)
      .distanceTo(new Vector3().setFromMatrixPosition(sensorWorld)),
  ).toBeCloseTo(Math.sqrt(12), 10);
});
