import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  type MeshStandardMaterial,
  Vector3,
} from "three";

import { clamp, smooth } from "./kit.ts";
import { solid } from "./solid.ts";

const POINTS = 13;
/** The length of cloth between two points. */
const GAP = 0.36;
const WIDTH = 0.72;
const SUBSTEPS = 2;
const PULLS = 7;
const TOP_SPEED = 40;

const BETWEEN = new Vector3();

interface Point {
  index: number;
  now: Vector3;
  before: Vector3;
  /** The point it hangs from. The first one is tied to the neck. */
  from: Point | null;
}

/** A strip of cloth: a chain of points that fly in the wind and pull on each other. */
export class Scarf {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  scale = 1;
  readonly #points: Point[] = [];
  readonly #corners = new BufferAttribute(new Float32Array(POINTS * 6), 3);

  constructor(color: string) {
    let from: Point | null = null;
    for (let index = 0; index < POINTS; index++) {
      const now = new Vector3(-index * GAP, 0, 0);
      const point: Point = { index, now, before: now.clone(), from };
      this.#points.push(point);
      from = point;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", this.#corners.setUsage(DynamicDrawUsage));
    const triangles: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) {
      const a = i * 2;
      triangles.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(triangles);
    this.mesh = new Mesh(geometry, solid({ color, side: DoubleSide, roughness: 0.85 }));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** Lays the scarf out straight behind a place. */
  reset(x: number, y: number, z: number): void {
    for (const point of this.#points) {
      point.now.set(x - point.index * GAP, y, z);
      point.before.copy(point.now);
    }
  }

  copy(other: Scarf): void {
    for (const point of this.#points) {
      const source = other.#points[point.index];
      if (!source) continue;
      point.now.copy(source.now);
      point.before.copy(source.before);
    }
  }

  step(dt: number, time: number, neck: Vector3, wind: number): void {
    const h = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) {
      this.#blow(h, time + i * h, wind);
      for (let j = 0; j < PULLS; j++) this.#pull(neck);
    }
    this.#shape(time);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #blow(h: number, time: number, wind: number): void {
    const drag = Math.exp(-5 * h);
    const limit = (speed: number) => clamp(speed, -TOP_SPEED, TOP_SPEED);
    for (const { index, now, before, from } of this.#points) {
      if (!from) continue;
      let vx = (now.x - before.x) / h;
      let vy = (now.y - before.y) / h;
      let vz = (now.z - before.z) / h;
      const gust = Math.sin(time * 7 - index * 0.55);
      const sideGust = Math.sin(time * 4.3 - index * 0.38 + 1.3);
      vx = wind + (vx - wind) * drag;
      vy = vy * drag + (-5 + gust * 30 + 5.5 * Math.sin(time * 1.7)) * h;
      vz = vz * drag + sideGust * 26 * h;
      before.copy(now);
      now.x += limit(vx) * h;
      now.y += limit(vy) * h;
      now.z += limit(vz) * h;
    }
  }

  /** Brings points that drifted apart or together back to the length of the cloth. */
  #pull(neck: Vector3): void {
    const gap = GAP * this.scale;
    for (const { now, from } of this.#points) {
      if (!from) {
        now.copy(neck);
        continue;
      }
      BETWEEN.subVectors(now, from.now);
      const distance = BETWEEN.length() || 1e-4;
      const error = (distance - gap) / distance;
      if (from.from) {
        from.now.addScaledVector(BETWEEN, error * 0.5);
        now.addScaledVector(BETWEEN, -error * 0.5);
      } else {
        now.addScaledVector(BETWEEN, -error);
      }
    }
  }

  #shape(time: number): void {
    for (const { index, now } of this.#points) {
      const along = index / (POINTS - 1);
      const twist = Math.sin(index * 0.33 - time * 3.6) * 0.95 * smooth(0, 0.25, along);
      const fullness = 0.42 + 0.75 * smooth(0, 0.35, along) - 0.3 * smooth(0.75, 1, along);
      const half = WIDTH * this.scale * 0.5 * fullness;
      const y = Math.cos(twist) * half;
      const z = Math.sin(twist) * half;
      this.#corners.setXYZ(index * 2, now.x, now.y + y, now.z + z);
      this.#corners.setXYZ(index * 2 + 1, now.x, now.y - y, now.z - z);
    }
    this.#corners.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}
