import {
  Color,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from "three";

import { TAU } from "./kit.ts";
import { prop } from "./props.ts";

const MATRIX = new Matrix4();
const TURN = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3();
const COLOR = new Color();
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

const DEFAULTS = {
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  /** Gravity. */
  g: -14,
  /** Seconds left. */
  life: 1,
  size: 0.2,
  drag: 0.6,
  /** Turns the particle round the origin, in radians a second. */
  swirl: 0,
};

type ParticleOptions = Partial<typeof DEFAULTS> & { color?: string };

interface Particle extends Required<typeof DEFAULTS> {
  lifetime: number;
  spin: number;
}

interface SprayOptions {
  speed?: number;
  colors?: readonly string[];
  size?: number;
  life?: number;
  /** Extra speed upwards, as a share of `speed`. */
  up?: number;
  g?: number;
}

/** Small cubes that fly off and shrink away. */
export class Burst {
  readonly mesh: InstancedMesh;
  readonly #material = new MeshBasicMaterial({ fog: false });
  readonly #particles: Particle[];
  #next = 0;

  constructor(max: number) {
    this.#particles = Array.from({ length: max }, () => ({
      ...DEFAULTS,
      life: 0,
      lifetime: 1,
      spin: 0,
    }));
    this.mesh = new InstancedMesh(prop("cube"), this.#material, max);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    COLOR.set("#fff");
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, HIDDEN);
      this.mesh.setColorAt(i, COLOR);
    }
  }

  /** Adds one particle, in place of the oldest when there is no room. */
  add({ color = "#ffffff", ...options }: ParticleOptions): void {
    const slot = this.#next;
    this.#next = (slot + 1) % this.#particles.length;
    const particle = this.#particles[slot];
    if (!particle) return;
    Object.assign(particle, DEFAULTS, options);
    particle.lifetime = particle.life;
    particle.spin = Math.random() * 9;
    this.mesh.setColorAt(slot, COLOR.set(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Throws `count` particles in every direction. */
  spray(x: number, y: number, z: number, count: number, options: SprayOptions = {}): void {
    const {
      speed = 8,
      colors = ["#ff6186", "#fff", "#bc9aff"],
      size = 0.22,
      life = 0.9,
      up = 0.5,
      g = -16,
    } = options;
    for (let i = 0; i < count; i++) {
      const round = Math.random() * TAU;
      const down = Math.acos(2 * Math.random() - 1);
      const pace = speed * (0.35 + Math.random() * 0.65);
      this.add({
        x,
        y,
        z,
        vx: Math.sin(down) * Math.cos(round) * pace,
        vy: Math.cos(down) * pace + up * speed,
        vz: Math.sin(down) * Math.sin(round) * pace,
        g,
        life: life * (0.5 + Math.random() * 0.7),
        size: size * (0.5 + Math.random()),
        color: colors[Math.floor(Math.random() * colors.length)] ?? "#ffffff",
      });
    }
  }

  step(dt: number): void {
    let changed = false;
    let slot = -1;
    for (const p of this.#particles) {
      slot++;
      if (p.life <= 0) continue;
      changed = true;
      p.life -= dt;
      if (p.life <= 0) {
        this.mesh.setMatrixAt(slot, HIDDEN);
        continue;
      }
      const slowing = Math.exp(-p.drag * dt);
      p.vx *= slowing;
      p.vy = p.vy * slowing + p.g * dt;
      p.vz *= slowing;
      if (p.swirl) {
        const cos = Math.cos(p.swirl * dt);
        const sin = Math.sin(p.swirl * dt);
        const { x } = p;
        p.x = x * cos - p.y * sin;
        p.y = x * sin + p.y * cos;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const size = p.size * Math.min(1, (p.life / p.lifetime) * 2.2);
      TURN.setFromEuler(ANGLES.set(p.life * p.spin, p.life * 4, 0));
      MATRIX.compose(PLACE.set(p.x, p.y, p.z), TURN, SCALE.setScalar(size));
      this.mesh.setMatrixAt(slot, MATRIX);
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.#material.dispose();
  }
}
