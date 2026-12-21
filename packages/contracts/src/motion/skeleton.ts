import type { AnimationClip, AnimationJoint, AnimationRig, RigPart } from "../index.ts";
import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import type { PlaybackClip } from "./playback.ts";

const root = "HumanoidRootPart";

export interface Bone {
  readonly joint: AnimationJoint;
  readonly parent: AnimationJoint | typeof root;
  readonly size: Vector3;
  readonly parentPivot: Vector3;
  readonly childPivot: Vector3;
  readonly bindRotation: Matrix4;
}

type Vector = readonly [number, number, number];
type BoneDefinition = readonly [
  joint: AnimationJoint,
  parent: Bone["parent"],
  size: Vector,
  parentPivot: Vector,
  childPivot: Vector,
  bindRotation?: keyof typeof r6BindRotations,
];

const r6BindRotations = {
  root: new Matrix4().makeBasis(new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)),
  left: new Matrix4().makeRotationY(-Math.PI / 2),
  right: new Matrix4().makeRotationY(Math.PI / 2),
};

const r6: readonly BoneDefinition[] = [
  ["Torso", root, [2, 2, 1], [0, 0, 0], [0, 0, 0], "root"],
  ["Head", "Torso", [1.25, 1.25, 1.25], [0, 1, 0], [0, -0.5, 0], "root"],
  ["Left Arm", "Torso", [1, 2, 1], [-1, 0.5, 0], [0.5, 0.5, 0], "left"],
  ["Right Arm", "Torso", [1, 2, 1], [1, 0.5, 0], [-0.5, 0.5, 0], "right"],
  ["Left Leg", "Torso", [1, 2, 1], [-1, -1, 0], [-0.5, 1, 0], "left"],
  ["Right Leg", "Torso", [1, 2, 1], [1, -1, 0], [0.5, 1, 0], "right"],
];

// Default Studio R15 attachment measurements, mirrored from the right side.
// https://github.com/hildlabs/openrig-studio/blob/main/src/core/rig.js
const r15: readonly BoneDefinition[] = [
  ["LowerTorso", root, [1.9914, 0.4007, 1.004], [0, -1, 0], [0, -0.2, 0]],
  ["UpperTorso", "LowerTorso", [1.9432, 1.698, 1.004], [0, 0.2, 0], [0, -0.849, 0]],
  ["Head", "UpperTorso", [1.159, 1.182, 1.1606], [0, 0.849, 0], [0, -0.5758, 0]],
  [
    "LeftUpperArm",
    "UpperTorso",
    [1.0011, 1.2416, 1.0019],
    [-0.9716, 0.5975, 0],
    [0.5005, 0.4189, 0],
  ],
  ["LeftLowerArm", "LeftUpperArm", [1.0011, 1.1175, 1.0019], [0, -0.355, 0], [0, 0.2747, 0]],
  ["LeftHand", "LeftLowerArm", [0.9843, 0.3158, 1.0283], [0, -0.5322, 0], [0, 0.1316, 0]],
  [
    "RightUpperArm",
    "UpperTorso",
    [1.0011, 1.2416, 1.0019],
    [0.9716, 0.5975, 0],
    [-0.5005, 0.4189, 0],
  ],
  ["RightLowerArm", "RightUpperArm", [1.0011, 1.1175, 1.0019], [0, -0.355, 0], [0, 0.2747, 0]],
  ["RightHand", "RightLowerArm", [0.9843, 0.3158, 1.0283], [0, -0.5322, 0], [0, 0.1316, 0]],
  ["LeftUpperLeg", "LowerTorso", [0.9928, 1.3629, 0.9727], [-0.5, -0.2, 0], [0, 0.4714, 0]],
  ["LeftLowerLeg", "LeftUpperLeg", [0.9928, 1.3007, 0.9728], [0, -0.4492, 0], [0, 0.4134, 0]],
  ["LeftFoot", "LeftLowerLeg", [1.0089, 0.312, 1.0011], [0, -0.5965, 0], [0, 0.106, 0]],
  ["RightUpperLeg", "LowerTorso", [0.9928, 1.3629, 0.9727], [0.5, -0.2, 0], [0, 0.4714, 0]],
  ["RightLowerLeg", "RightUpperLeg", [0.9928, 1.3007, 0.9728], [0, -0.4492, 0], [0, 0.4134, 0]],
  ["RightFoot", "RightLowerLeg", [1.0089, 0.312, 1.0011], [0, -0.5965, 0], [0, 0.106, 0]],
];

const rigs = {
  R6: { bones: r6, rootHeight: 3 },
  R15: { bones: r15, rootHeight: 3.1925 },
};

/** How far the root part's center stands above the ground. */
export const rootHeight = (rig: AnimationRig) => rigs[rig].rootHeight;

export function skeleton(rig: AnimationRig): readonly Bone[] {
  return rigs[rig].bones.map(([joint, parent, size, parentPivot, childPivot, frame]) => ({
    joint,
    parent,
    size: new Vector3(...size),
    parentPivot: new Vector3(...parentPivot),
    childPivot: new Vector3(...childPivot),
    bindRotation: frame ? r6BindRotations[frame].clone() : new Matrix4(),
  }));
}

function eulerDegrees([x, y, z]: Vector): Euler {
  return new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z), "XYZ");
}

export function partFrame(part: RigPart): Matrix4 {
  const frame = new Matrix4();
  if (part.rotation) frame.makeRotationFromEuler(eulerDegrees(part.rotation));
  return frame.setPosition(...part.position);
}

interface SampleKey {
  readonly time: number;
  readonly position: Vector3;
  readonly rotation: Quaternion;
}

function sampleTrack(keys: readonly SampleKey[], time: number): Matrix4 {
  const next = keys.findIndex((key) => key.time >= time);
  const end = keys.at(next)!;
  if (next <= 0 || time === end.time) {
    return new Matrix4().makeRotationFromQuaternion(end.rotation).setPosition(end.position);
  }
  const start = keys[next - 1]!;
  const fraction = (time - start.time) / (end.time - start.time);
  const position = new Vector3().lerpVectors(start.position, end.position, fraction);
  const rotation = new Quaternion().slerpQuaternions(start.rotation, end.rotation, fraction);
  return new Matrix4().makeRotationFromQuaternion(rotation).setPosition(position);
}

export interface SampledBone {
  readonly world: Matrix4;
  readonly motor: Matrix4;
  readonly pivot: Vector3;
}

interface PlaybackBone {
  readonly joint: string;
  readonly parent: string;
  readonly parentToPivot: Matrix4;
  readonly avatar?: {
    readonly pivotToCenter: Matrix4;
    readonly bindRotation: Matrix4;
    readonly inverseBindRotation: Matrix4;
  };
}

type Sampler<Joint extends string = string> = (time: number) => ReadonlyMap<Joint, SampledBone>;

export function createSampler(clip: AnimationClip): Sampler<AnimationJoint>;
export function createSampler(clip: PlaybackClip): Sampler;
export function createSampler(clip: PlaybackClip): Sampler {
  const authoredTracks = clip.rig === "Custom" && clip.bindPose ? [] : clip.tracks;
  const tracks = new Map(
    authoredTracks.map(({ joint, keys }) => [
      joint,
      keys.map(({ time, position, rotation }): SampleKey => ({
        time,
        position: position ? new Vector3(...position) : new Vector3(),
        rotation: new Quaternion().setFromEuler(eulerDegrees(rotation)),
      })),
    ]),
  );
  const bones: readonly PlaybackBone[] =
    clip.rig === "Custom"
      ? clip.model.joints.map(({ name, parent, offset }) => ({
          joint: name,
          parent,
          parentToPivot: new Matrix4().makeTranslation(...offset),
        }))
      : skeleton(clip.rig).map(({ joint, parent, parentPivot, childPivot, bindRotation }) => ({
          joint,
          parent,
          parentToPivot: new Matrix4().makeTranslation(parentPivot),
          avatar: {
            pivotToCenter: new Matrix4().makeTranslation(childPivot.negate()),
            bindRotation,
            inverseBindRotation: bindRotation.clone().transpose(),
          },
        }));
  const height = clip.rig === "Custom" ? clip.model.rootHeight : rootHeight(clip.rig);
  const rootWorld = new Matrix4().makeTranslation(0, height, 0);

  return (time) => {
    const poses = new Map<string, SampledBone>();
    for (const { joint, parent, parentToPivot, avatar } of bones) {
      const parentWorld = parent === root ? rootWorld : poses.get(parent)!.world;
      const keys = tracks.get(joint);
      const offset = keys ? sampleTrack(keys, time) : new Matrix4();
      const world = parentWorld.clone().multiply(parentToPivot).multiply(offset);
      const pivot = new Vector3().setFromMatrixPosition(world);
      let motor = offset;
      if (avatar) {
        world.multiply(avatar.pivotToCenter);
        // C0 and C1 share the bind rotation, so both rotation and translation
        // use the same change of basis to obtain Pose.CFrame.
        motor = avatar.inverseBindRotation.clone().multiply(offset).multiply(avatar.bindRotation);
      }
      poses.set(joint, { world, motor, pivot });
    }
    return poses;
  };
}
