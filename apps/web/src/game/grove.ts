import {
  Euler,
  type InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  type Scene,
  Vector3,
} from "three";

import type { Course, Reach } from "./course.ts";
import { hideFrom, instances, sendInstances } from "./instances.ts";
import { backOut, clamp, hash, lerp } from "./kit.ts";
import { prop } from "./props.ts";

const MAX_PLANTS = 34;

const MATRIX = new Matrix4();
const TURN = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3();

interface GroveOptions {
  kind: "pine" | "crystal";
  /** Shifts the places, so two groves do not grow on the same ones. */
  seed: number;
  /** The share of places where something grows. */
  chance: number;
  scale: number;
}

/** Things that grow along the platforms. */
export class Grove {
  readonly #scene: Scene;
  readonly #material: Material;
  readonly #options: GroveOptions;
  #mesh: InstancedMesh | null = null;
  #grown = 0;

  constructor(scene: Scene, material: Material, options: GroveOptions) {
    this.#scene = scene;
    this.#material = material;
    this.#options = options;
  }

  draw(on: boolean, reach: Reach, course: Course, quick: number): void {
    this.#grown = lerp(this.#grown, on ? 1 : 0, quick * 0.9);
    if (!on && this.#grown < 0.02) {
      if (this.#mesh) this.#mesh.visible = false;
      return;
    }
    if (!this.#mesh) {
      this.#mesh = instances(prop(this.#options.kind), this.#material, MAX_PLANTS);
      this.#scene.add(this.#mesh);
    }
    this.#mesh.visible = true;
    const count = this.#plant(this.#mesh, reach, course);
    hideFrom(this.#mesh, count);
    sendInstances(this.#mesh);
  }

  dispose(): void {
    this.#mesh?.dispose();
  }

  #plant(mesh: InstancedMesh, reach: Reach, course: Course): number {
    const { kind, seed, chance, scale } = this.#options;
    const end = reach.x + reach.lead + 6;
    let count = 0;
    for (let x = Math.floor(reach.x - reach.trailLen - 12); x < end && count < MAX_PLANTS; x++) {
      const luck = hash(x, 31, seed);
      if (luck > chance) continue;
      const { a, b, h, check, bar } = course.at(x);
      const barred = bar !== null && Math.abs(x + 0.5 - bar) < 1.2;
      if (check || barred || x < a + 0.4 || x > b - 1.2) continue;
      const ahead = x + 0.5 - reach.x;
      const arrived = clamp((reach.lead - 2 - ahead) / 3.5);
      const sunk = clamp((-reach.trailLen + 1 - ahead) / 3);
      if (arrived <= 0 || sunk >= 1) continue;
      const size = Math.max(0, backOut(arrived)) * scale * (0.75 + luck) * this.#grown * (1 - sunk);
      const inFront = kind === "crystal" && luck < 0.08;
      TURN.setFromEuler(ANGLES.set(0, luck * 40, 0));
      PLACE.set(x + 0.5, h + 0.1 - sunk * 3, inFront ? 1.6 : -1.35);
      mesh.setMatrixAt(count++, MATRIX.compose(PLACE, TURN, SCALE.setScalar(size)));
    }
    return count;
  }
}
