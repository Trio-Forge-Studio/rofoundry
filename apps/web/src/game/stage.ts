import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";

import { axles } from "./kart.ts";
import { TAU, hash, lerp, smooth } from "./kit.ts";
import { shadowBox, sunlight } from "./lights.ts";
import { Owned } from "./owned.ts";
import { Burst } from "./particles.ts";
import { env, prop } from "./props.ts";
import { Hero } from "./runner.ts";
import { solid } from "./solid.ts";

export { Monument } from "./monument.ts";

/** How many times each clip plays while the timeline goes round once. */
export const CLIPS = { run: 3, jump: 2, dance: 1, wave: 1, strike: 2 } as const;

export type ClipName = keyof typeof CLIPS;
export type EffectName = "sparks" | "confetti" | "portal" | "frost";
export type ModelName = "kart" | "duck" | "crystal" | "pine" | "crown";
export type StageMode = "model" | "icon" | "thumb" | "anim" | "effect" | "sound";

/** Seconds for the timeline to go round once. */
const TIMELINE = 2;
const MODEL_SCALES: Record<ModelName, number> = {
  kart: 1.02,
  crystal: 1.7,
  pine: 1.25,
  duck: 2,
  crown: 2.6,
};
const NO_MIST = [-60, -80] as const;

const SPARKS = ["#fff6c9", "#ffb63f", "#ff6186"];
const CONFETTI = ["#ff6186", "#ffd23f", "#48d3ef", "#7be0b5", "#bc9aff"];
const FROST = ["#fff", "#9fe4ff", "#c8d8ff"];
const PORTAL = ["#bc9aff", "#ff789b", "#fff", "#7651d3"];
const HAMMER_SPARKS = ["#ffd23f", "#ff6186", "#fff"];

const TIP = new Vector3();

/** The workshop table: one model to turn, an avatar that plays clips, or an effect. */
export class Stage {
  readonly scene = new Scene();
  /** The plinth. */
  readonly base = new Group();
  readonly burst = new Burst(320);
  mode: StageMode = "model";
  name: ModelName = "kart";
  /** How far the model is turned, how fast it turns and how far it leans, in radians. */
  spin = 0.6;
  spinV = 0;
  tilt = 0;
  /** Goes from 0 to 1 while a new model drops in. */
  pop = 1;
  clip: ClipName = "run";
  playing = true;
  /** The place on the timeline, from 0 to 1. */
  head = 0;
  effect: EffectName = "sparks";
  /** Seconds until the effect goes off by itself. */
  next = 0.3;

  readonly #owned = new Owned();
  readonly #camera = new PerspectiveCamera(28, 1, 0.5, 100);
  readonly #turntable = new Group();
  readonly #item: Mesh;
  readonly #axles: Mesh[];
  readonly #hero = new Hero();
  readonly #hammer: Mesh;
  #t = 0;
  #struck = false;

  constructor() {
    const { scene } = this;
    const owned = this.#owned;
    const hero = this.#hero;
    scene.environment = env.map;
    scene.environmentIntensity = 0.7;
    const key = owned.add(sunlight("#fff3ee", 2.9, 1024));
    key.position.set(5, 9, 6);
    key.shadow.normalBias = 0.03;
    shadowBox(key, { left: -6, right: 6, top: 6, bottom: -6 });
    const rim = owned.add(new DirectionalLight("#ff789b", 2.2));
    rim.position.set(-6, 3, -5);
    scene.add(key, rim, owned.add(new HemisphereLight("#e5dcff", "#6a45c9", 0.8)));

    this.#buildPlinth();
    const material = owned.add(solid({ vertexColors: true, roughness: 0.45 }, { mist: NO_MIST }));
    this.#item = new Mesh(prop("kart"), material);
    this.#item.castShadow = true;
    this.#axles = axles(material);
    this.#turntable.add(this.#item, ...this.#axles);

    this.#hammer = hero.hold(prop("hammer"));
    this.#hammer.visible = false;
    hero.scarf.reset(0, 2.4, 0);
    owned.addAll(hero, this.burst);
    scene.add(this.base, this.#turntable, hero.root, hero.scarf.mesh, this.burst.mesh);
  }

  show(name: ModelName): void {
    this.name = name;
    this.#item.geometry = prop(name);
    for (const axle of this.#axles) axle.visible = name === "kart";
    this.pop = 0;
    this.spin = 0.45;
    this.tilt = 0;
  }

  /** Sets off the effect at a place on the table. A portal always opens in the middle. */
  fire(x = 0, y = 1.6): void {
    const { burst } = this;
    if (this.effect === "sparks") {
      const sparks = { speed: 8, size: 0.15, life: 1.1, g: -13, colors: SPARKS };
      burst.spray(x, y, 0, 60, sparks);
    } else if (this.effect === "confetti") {
      const confetti = { speed: 7, size: 0.21, life: 2, g: -5, up: 0.7, colors: CONFETTI };
      burst.spray(x, y, 0, 80, confetti);
    } else if (this.effect === "frost") {
      this.#fireFrost(x, y);
    } else {
      this.#firePortal();
    }
  }

  /** While the visitor drags the model, it does not turn by itself. */
  step(dt: number, dragging = false): void {
    const time = Math.min(dt, 0.05);
    this.#t += time;
    if (!dragging) {
      this.spinV = lerp(this.spinV, 0.45, 1 - Math.exp(-time * 1.5));
      this.spin += this.spinV * time;
      this.tilt = lerp(this.tilt, 0, 1 - Math.exp(-time * 2));
    }
    const animated = this.mode === "anim";
    this.#turntable.visible = this.mode === "model";
    this.#hero.root.visible = animated;
    this.#hero.scarf.mesh.visible = animated;
    this.base.visible = this.mode !== "effect";

    this.#turnModel(time);
    if (animated) this.#animate(time);
    if (this.mode === "effect" && time) {
      this.next -= time;
      if (this.next <= 0) {
        this.fire();
        this.next = 1.9;
      }
    }
    this.burst.step(time);
  }

  /** Aims the camera for a window of this shape. */
  frame(aspect: number): PerspectiveCamera {
    const { mode } = this;
    const camera = this.#camera;
    const width = mode === "anim" ? 6.4 : 6.8;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const distance = Math.max(3.2 / tan, width / 2 / (tan * aspect));
    camera.aspect = aspect;
    if (mode === "effect") {
      camera.position.set(0, 0.6, distance);
      camera.lookAt(0, 0.6, 0);
    } else if (mode === "anim") {
      this.#lookDown(2.15, distance * 1.22, 0.2);
    } else {
      this.#lookDown(1.45, distance, 0.36);
    }
    camera.updateProjectionMatrix();
    return camera;
  }

  /** Frees what this stage made for itself. The loaded models stay. */
  dispose(): void {
    this.#owned.dispose();
    this.scene.clear();
  }

  #lookDown(y: number, distance: number, slope: number): void {
    this.#camera.position.set(0, y + distance * slope, distance * 0.95);
    this.#camera.lookAt(0, y, 0);
  }

  /** A plinth of stone blocks from the bridge. */
  #buildPlinth(): void {
    const look = solid({ color: "#7d68bf", vertexColors: true }, { mist: NO_MIST });
    const stone = this.#owned.add(look);
    for (let x = -3; x <= 3; x++) {
      for (let z = -3; z <= 3; z++) {
        const fromMiddle = Math.hypot(x, z);
        if (fromMiddle > 3.3) continue;
        const block = new Mesh(prop("block"), stone);
        const drop = fromMiddle > 2.4 ? 0.45 : 0;
        block.position.set(x, -0.5 - drop - hash(x, z) * 0.06, z);
        block.receiveShadow = true;
        block.castShadow = true;
        this.base.add(block);
      }
    }
  }

  #turnModel(dt: number): void {
    this.pop = Math.min(1, this.pop + dt * 2.4);
    const u = this.pop - 1;
    const grown = 1 + 2.7 * u * u * u + 1.7 * u * u;
    this.#turntable.rotation.set(this.tilt, this.spin, 0);
    this.#turntable.scale.setScalar(Math.max(0.01, grown * MODEL_SCALES[this.name]));
    this.#turntable.position.y = (1 - this.pop) * 1.5;
  }

  #animate(dt: number): void {
    const { clip } = this;
    const hero = this.#hero;
    if (this.playing) this.head = (this.head + dt / TIMELINE) % 1;
    const half = (this.head * 2) % 1;
    let phase = this.head * TAU * CLIPS[clip];
    let vy = 0;
    let y = 0;
    if (clip === "jump") {
      y = 4.6 * half * (1 - half);
      vy = 11 * (1 - 2 * half);
    }
    if (clip === "strike") {
      phase = half < 0.55 ? 1 - smooth(0, 0.55, half) : smooth(0.55, 0.68, half);
      if (half > 0.66 && !this.#struck) this.#strike();
      if (half < 0.5) this.#struck = false;
    }
    const sideways = clip === "run" || clip === "jump" || clip === "strike";
    this.#hammer.visible = clip === "strike";
    hero.root.scale.setScalar(1.12);
    hero.root.position.set(clip === "strike" ? -0.5 : 0, y, 0);
    hero.root.rotation.y = sideways ? 1.1 : 0.25;
    hero.play(clip, phase, vy);
    hero.cloth(dt || 0.016, this.#t, clip === "run" ? -7 : -2.4);
  }

  #strike(): void {
    this.#struck = true;
    this.#hero.play("strike", 1);
    const { x, y, z } = this.#hero.tip(TIP);
    const sparks = { speed: 5, size: 0.12, life: 0.7, colors: HAMMER_SPARKS };
    this.burst.spray(x, y, z, 26, sparks);
  }

  #fireFrost(x: number, y: number): void {
    for (let i = 0; i < 80; i++) {
      const angle = Math.random() * TAU;
      const speed = 8 * Math.random();
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      this.burst.add({
        x: x + cos * 0.2,
        y: y + sin * 0.2,
        vx: cos * speed,
        vy: sin * speed,
        g: -0.8,
        drag: 2.4,
        life: 1.6,
        size: 0.17,
        color: FROST[i % FROST.length] ?? "#fff",
      });
    }
  }

  #firePortal(): void {
    const count = 130;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      this.burst.add({
        x: cos * 1.75,
        y: sin * 1.75,
        vx: -cos * 0.5,
        vy: -sin * 0.5,
        g: 0,
        drag: 0.1,
        swirl: 3.4,
        life: 1.2 + Math.random() * 1.4,
        size: 0.24,
        color: PORTAL[i % PORTAL.length] ?? "#fff",
      });
    }
  }
}
