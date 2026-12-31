import {
  type Bone,
  type BufferGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import { TAU, clamp, lerp } from "./kit.ts";
import { Owned } from "./owned.ts";
import { type MoveName, avatar, isMesh, isSkinnedMesh, move } from "./props.ts";
import { Scarf } from "./scarf.ts";
import { solid } from "./solid.ts";

// Our people are shorter in the limb than the rig the moves were keyed on: joints bend less, hips travel less.
const BEND: Record<string, number> = {
  LeftLowerLeg: 0.62,
  RightLowerLeg: 0.62,
  LeftFoot: 0,
  RightFoot: 0,
  LeftLowerArm: 0.75,
  RightLowerArm: 0.75,
};
const HIP = new Vector3(0, 0, -1);
const TRAVEL = 0.66;

const RIG_SCALE = 0.66;
const FROM_RIG = new Matrix4()
  .makeRotationY(Math.PI)
  .scale(new Vector3(RIG_SCALE, RIG_SCALE, RIG_SCALE));
const [SCARF_COLOR, ...FRIEND_COLORS] = ["#ff5a83", "#ffd23f", "#48c6ef", "#7be0b5"] as const;

const UP = new Vector3(0, 1, 0);
const TURN = new Quaternion();
const PLACE = new Vector3();

interface Joint {
  bone: Bone;
  name: string;
  /** How much of a move this joint follows, from 0 to 1. */
  bend: number;
  /** The turn before the head looks aside. */
  turn: Quaternion;
  restTurn: Quaternion;
  restPlace: Vector3;
  /** Where the bone stands in page units, on a character that stands still. */
  restMatrix: Matrix4;
}

interface Attachment {
  x: number;
  y: number;
  z: number;
  /** Radians round the X axis. */
  tilt?: number;
  scale?: number;
}

function isBone(object: Object3D): object is Bone {
  return "isBone" in object;
}

/** How far into a clip to look, from 0 to 1. */
function moment(name: MoveName, phase: number, vy: number): number {
  if (name === "jump") return (1 - clamp(vy / 12, -1, 1)) / 2;
  if (name === "strike") return clamp(phase);
  return (((phase / TAU) % 1) + 1) % 1;
}

/**
 * One of our block people. Moves are read by position rather than played, so a pose can be scrubbed,
 * blended or held.
 */
export class Runner {
  readonly root = new Group();
  /** Radians the head turns aside, towards the visitor. */
  glance = 0;
  readonly #owned = new Owned();
  readonly #joints = new Map<string, Joint>();
  readonly #wrap: MeshStandardMaterial;
  readonly #gear = this.#owned.add(solid({ vertexColors: true, roughness: 0.45 }));
  #headwear: Mesh | null = null;
  #tool: Mesh | null = null;
  #looking = 0;
  #fresh = true;

  /** `index` picks the avatar: 0 is the visitor, 1 to 3 are the friends. */
  constructor(index: number) {
    const { body: original, sheet } = avatar(index);
    const color = FRIEND_COLORS[index - 1] ?? SCARF_COLOR;
    this.#wrap = this.#owned.add(solid({ vertexColors: true, roughness: 0.8, color }));
    const skin = this.#owned.add(solid({ map: sheet, roughness: 0.55 }));
    const hair = this.#owned.add(solid({ vertexColors: true, roughness: 0.6 }));

    const body = clone(original);
    body.updateMatrixWorld(true);
    body.traverse((object) => {
      if (isBone(object)) this.#addJoint(object);
      if (isSkinnedMesh(object)) this.#owned.add(object.skeleton);
      if (!isMesh(object)) return;
      if (object.name.includes("Body")) object.material = skin;
      else if (object.name.includes("Tint")) object.material = this.#wrap;
      else object.material = hair;
      object.castShadow = true;
      object.receiveShadow = true;
      object.frustumCulled = false;
    });

    const turned = new Group();
    turned.rotation.y = Math.PI;
    turned.scale.setScalar(RIG_SCALE);
    turned.add(body);
    this.root.rotation.y = Math.PI / 2;
    this.root.add(turned);
  }

  tint(color: string | null): void {
    this.#wrap.color.set(color ?? SCARF_COLOR);
  }

  hat(geometry: BufferGeometry | null): void {
    this.#headwear?.removeFromParent();
    this.#headwear = null;
    if (!geometry) return;
    this.#headwear = new Mesh(geometry, this.#gear);
    this.#headwear.castShadow = true;
    this.attach("Head", this.#headwear, { x: 0, y: 3.3, z: -0.05, tilt: -0.08, scale: 1.12 });
  }

  /** Puts something in the right hand. */
  hold(geometry: BufferGeometry): Mesh {
    const tool = new Mesh(geometry, this.#gear);
    tool.castShadow = true;
    this.attach("RightHand", tool, { x: -0.75, y: 1.14, z: 0.42, tilt: Math.PI / 2 });
    this.#tool = tool;
    return tool;
  }

  /** Where the hammer in the hand lands. */
  tip(out: Vector3): Vector3 {
    if (!this.#tool) return out;
    this.root.updateWorldMatrix(true, true);
    return out.set(0, 0.86, 0.6).applyMatrix4(this.#tool.matrixWorld);
  }

  /**
   * Takes a pose. `phase` is radians round a loop, or 0 to 1 for a strike, and `vy` the vertical speed
   * for a jump. `blend` is how much of the way to go from the last pose.
   */
  play(name: MoveName, phase: number, vy = 0, blend = 1): void {
    const { length, tracks, turns, carries } = move(name);
    const time = moment(name, phase, vy) * length;
    const amount = this.#fresh ? 1 : blend;
    this.#fresh = false;

    for (const track of tracks) {
      const joint = this.#joints.get(track.bone);
      if (!joint) continue;
      const sample = track.at.evaluate(time);
      if (track.what === "position") {
        PLACE.fromArray(sample).sub(HIP).multiplyScalar(TRAVEL).add(joint.restPlace);
        joint.bone.position.lerp(PLACE, amount);
      } else {
        TURN.fromArray(sample);
        if (joint.bend < 1) TURN.slerp(joint.restTurn, 1 - joint.bend);
        joint.turn.slerp(TURN, amount);
      }
    }
    for (const joint of this.#joints.values()) {
      if (!turns.has(joint.name)) joint.turn.slerp(joint.restTurn, amount);
      if (!carries.has(joint.name)) joint.bone.position.lerp(joint.restPlace, amount);
      joint.bone.quaternion.copy(joint.turn);
    }

    // Behind the wheel the shins are inside the kart's nose.
    const shins = name === "drive" ? 0.001 : 1;
    this.#joint("LeftLowerLeg").bone.scale.setScalar(shins);
    this.#joint("RightLowerLeg").bone.scale.setScalar(shins);

    this.#looking = lerp(this.#looking, this.glance, amount);
    if (this.#looking) {
      TURN.setFromAxisAngle(UP, this.#looking);
      this.#joint("Head").bone.quaternion.premultiply(TURN);
    }
  }

  dispose(): void {
    this.#owned.dispose();
  }

  /** Fixes something to a bone. The place is in page units on the character standing still, facing +Z. */
  attach(name: string, object: Object3D, place: Attachment): void {
    const { x, y, z, tilt = 0, scale = 1 } = place;
    const { bone, restMatrix } = this.#joint(name);
    const offset = new Matrix4().compose(
      new Vector3(x, y, z),
      new Quaternion().setFromEuler(new Euler(tilt, 0, 0)),
      new Vector3(scale, scale, scale),
    );
    object.matrixAutoUpdate = false;
    object.matrix.copy(restMatrix).invert().multiply(offset);
    bone.add(object);
  }

  #joint(name: string): Joint {
    const joint = this.#joints.get(name);
    if (!joint) throw new Error(`The avatar has no bone "${name}"`);
    return joint;
  }

  #addJoint(bone: Bone): void {
    this.#joints.set(bone.name, {
      bone,
      name: bone.name,
      bend: BEND[bone.name] ?? 1,
      turn: bone.quaternion.clone(),
      restTurn: bone.quaternion.clone(),
      restPlace: bone.position.clone(),
      restMatrix: FROM_RIG.clone().multiply(bone.matrixWorld),
    });
  }
}

/** The visitor's avatar, the only one with a scarf. */
export class Hero extends Runner {
  readonly scarf = new Scarf(SCARF_COLOR);
  readonly #nape = new Object3D();
  readonly #neck = new Vector3();

  constructor() {
    super(0);
    this.attach("UpperTorso", this.#nape, { x: 0, y: 2.22, z: -0.44 });
  }

  override tint(color: string | null): void {
    super.tint(color);
    this.scarf.mesh.material.color.set(color ?? SCARF_COLOR);
  }

  /** Moves the scarf, once the pose is set. */
  cloth(dt: number, time: number, wind = 0): void {
    this.root.updateWorldMatrix(true, true);
    this.#neck.setFromMatrixPosition(this.#nape.matrixWorld);
    this.scarf.step(dt, time, this.#neck, wind);
  }

  override dispose(): void {
    super.dispose();
    this.scarf.dispose();
  }
}
