import {
  Bone,
  type Camera,
  Matrix4,
  type MeshStandardMaterial,
  type Scene,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";

import type { Reach } from "./course.ts";
import { lerp, smooth } from "./kit.ts";
import type { ready } from "./props.ts";
import { solid } from "./solid.ts";

type Rig = NonNullable<(typeof ready)["dragon"]>;

/** The path is measured in steps of half a bone, in model units. */
const STEP = 0.625;
const STEPS = 66;

const AHEAD = new Vector3();
const HERE = new Vector3();
const UP = new Vector3();
const HUB = new Vector3();
const SCALE = new Vector3();
const ORIGIN = new Vector3();
const FRAME = new Matrix4();
const PART = new Matrix4();

interface Vertebra {
  bone: Bone;
  rest: Matrix4;
  part: "head" | "jaw" | "wing" | "spine";
  x: number;
  y: number;
  z: number;
}

function partOf(name: string): Vertebra["part"] {
  if (name === "Head") return "head";
  if (name === "Jaw") return "jaw";
  return name.startsWith("Wing") ? "wing" : "spine";
}

/** The dragon swims along a loop: every bone of its spine is placed on the path, one after the other. */
export class Dragon {
  readonly mesh: SkinnedMesh;
  readonly #material: MeshStandardMaterial;
  readonly #skeleton: Skeleton;
  readonly #vertebrae: Vertebra[];
  /** Where each step along the body is on the loop, in radians. */
  readonly #angles = new Float64Array(STEPS);
  #time = 0;
  #radius = 9;
  #height = 2.4;
  #size = 0.95;

  constructor(scene: Scene, rig: Rig) {
    this.#vertebrae = rig.bones.map(({ name, rest }) => {
      const bone = new Bone();
      bone.name = name;
      bone.matrixAutoUpdate = false;
      const { x, y, z } = new Vector3().setFromMatrixPosition(rest);
      return { bone, rest, part: partOf(name), x, y, z };
    });
    const bones = this.#vertebrae.map(({ bone }) => bone);
    this.#skeleton = new Skeleton(bones, rig.inverses);
    this.#material = solid({ vertexColors: true, roughness: 0.42 });
    this.mesh = new SkinnedMesh(rig.geometry, this.#material);
    this.mesh.bind(this.#skeleton, new Matrix4());
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(...bones, this.mesh);
  }

  /** `near` is 0 far away in the sky and 1 on its loop, behind the obby. */
  fly(time: number, near: number, reach: Reach, ground: number): void {
    const slim = reach.lead <= 11.5;
    const far = (1 - near) * 46;
    this.#time = time;
    this.#radius = slim ? 8 : 9;
    this.#height = slim ? 1.6 : 2.4;
    this.#size = slim ? 0.72 : 0.95;
    HUB.set(
      reach.x + (slim ? 1 : 7.5) + far * 0.6,
      ground + (slim ? 3 : 5.4) + far * 0.5,
      -17 - far * 0.7,
    );
    this.#measure();

    const mouth = 0.12 + 0.3 * smooth(0.3, 1, Math.sin(time * 1.1));
    const flap = 0.15 + 0.45 * Math.sin(time * 2.2);
    for (const { bone, rest, part, x, y, z } of this.#vertebrae) {
      if (part === "head" || part === "jaw") {
        this.#frameAt(0);
        FRAME.multiply(PART.makeRotationX(0.08 * Math.sin(time * 2)));
        FRAME.multiply(PART.makeRotationY(0.1 * Math.sin(time * 1.3)));
      } else {
        this.#frameAt(z);
      }
      if (part === "jaw") {
        FRAME.multiply(PART.makeTranslation(x, y, z));
        FRAME.multiply(PART.makeRotationX(-mouth));
        FRAME.multiply(PART.makeTranslation(-x, -y, -z));
      } else if (part === "wing") {
        FRAME.multiply(PART.makeTranslation(x, y, 0));
        FRAME.multiply(PART.makeRotationZ(x < 0 ? -flap : flap));
        FRAME.multiply(PART.makeTranslation(-x, -y, -z));
      } else {
        FRAME.multiply(PART.makeTranslation(0, 0, -z));
      }
      bone.matrix.multiplyMatrices(FRAME, rest);
    }
  }

  /** Is its face well inside the frame of this camera? */
  faces(camera: Camera): boolean {
    const head = this.#vertebrae.find(({ part }) => part === "head");
    if (!head) return false;
    HERE.setFromMatrixPosition(head.bone.matrixWorld).project(camera);
    return Math.abs(HERE.x) < 0.6 && Math.abs(HERE.y) < 0.6;
  }

  dispose(): void {
    this.#skeleton.dispose();
    this.#material.dispose();
  }

  /** A slow loop in the sky, always behind the obby. */
  #loopAt(angle: number, out: Vector3): Vector3 {
    const t = this.#time;
    const swell = 0.8 + 0.2 * Math.sin(t * 0.23);
    return out.set(
      HUB.x + this.#radius * Math.sin(angle),
      HUB.y - this.#height * Math.cos(angle) * swell + 0.5 * Math.sin(angle * 3 + t * 0.6),
      HUB.z + 8 * Math.cos(angle),
    );
  }

  /** Walks back from the head in equal steps, so the body keeps its length all round the loop. */
  #measure(): void {
    let angle = this.#time * 0.36 + 2.2;
    this.#angles[0] = angle;
    for (let i = 1; i < STEPS; i++) {
      this.#loopAt(angle, AHEAD);
      this.#loopAt(angle - 0.02, HERE);
      angle -= (0.02 * STEP * this.#size) / Math.max(0.02, AHEAD.distanceTo(HERE));
      this.#angles[i] = angle;
    }
  }

  /** Sets `FRAME` to the place and direction of the body, `distance` behind the head. */
  #frameAt(distance: number): void {
    const steps = Math.min(63.9, distance / STEP);
    const step = Math.floor(steps);
    const angle = lerp(this.#angles[step] ?? 0, this.#angles[step + 1] ?? 0, steps - step);
    this.#loopAt(angle + 0.02, AHEAD);
    this.#loopAt(angle - 0.02, HERE);
    AHEAD.sub(HERE).normalize();
    this.#loopAt(angle, HERE);
    UP.copy(HUB).sub(HERE).setY(0).normalize().multiplyScalar(0.45);
    UP.y += 1;
    FRAME.lookAt(ORIGIN, AHEAD, UP).scale(SCALE.setScalar(this.#size)).setPosition(HERE);
  }
}
