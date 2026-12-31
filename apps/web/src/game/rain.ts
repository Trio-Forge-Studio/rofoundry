import { Euler, type InstancedMesh, type Material, Matrix4, Quaternion, Vector3 } from "three";

import type { Course } from "./course.ts";
import { instances, sendInstances } from "./instances.ts";
import { hash } from "./kit.ts";
import { prop } from "./props.ts";
import type { GameState } from "./state.ts";

const MATRIX = new Matrix4();
const TURN = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3();

type RainKind = NonNullable<GameState["rain"]>;

interface Drop {
  x: number;
  y: number;
  z: number;
  vy: number;
  spin: number;
  bounces: number;
}

/** Snow, or food and shapes that bounce on the platforms. */
export class Rain {
  readonly kind: RainKind;
  readonly mesh: InstancedMesh;
  readonly #drops: Drop[];

  constructor(kind: RainKind, material: Material, x: number) {
    const count = kind === "flake" ? 120 : 34;
    this.kind = kind;
    this.mesh = instances(prop(kind), material, count);
    this.#drops = Array.from({ length: count }, (_, i) => ({
      x: x + hash(i, 21) * 46 - 20,
      y: 14 + hash(i, 22) * 30,
      z: -11 + hash(i, 23) * 15,
      vy: 0,
      spin: hash(i, 24) * 9,
      bounces: 0,
    }));
  }

  /** `sea` is the height where a drop is gone and falls again from above. */
  fall(dt: number, time: number, x: number, gravity: number, sea: number, course: Course): void {
    const snow = this.kind === "flake";
    const size = snow ? 0.34 : 0.92;
    let i = 0;
    for (const drop of this.#drops) {
      if (snow) {
        drop.y -= dt * 4;
        drop.x += Math.sin(time + i) * dt * 0.8;
      } else {
        drop.vy = Math.max(drop.vy - 15 * gravity * dt, -13);
        drop.y += drop.vy * dt;
        if (Math.abs(drop.z) < 2) this.#bounce(drop, course.floor(drop.x));
      }
      if (drop.y < sea) {
        drop.x = x + Math.random() * 48 - 18;
        drop.y = 14 + Math.random() * 8;
        drop.vy = -4;
        drop.bounces = 0;
      } else if (drop.x < x - 26) {
        drop.x += 50;
      }
      drop.spin += dt * (snow ? 1 : 2.4);
      TURN.setFromEuler(ANGLES.set(drop.spin * 0.8, drop.spin, i));
      MATRIX.compose(PLACE.set(drop.x, drop.y, drop.z), TURN, SCALE.setScalar(size));
      this.mesh.setMatrixAt(i, MATRIX);
      i++;
    }
    sendInstances(this.mesh);
  }

  dispose(): void {
    this.mesh.dispose();
  }

  #bounce(drop: Drop, floor: number | null): void {
    if (floor === null || drop.bounces >= 2) return;
    if (drop.y >= floor + 0.5 || drop.y <= floor - 0.8) return;
    drop.y = floor + 0.5;
    drop.vy = Math.abs(drop.vy) * 0.42;
    drop.bounces++;
  }
}
