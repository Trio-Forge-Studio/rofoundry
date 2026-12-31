import { Fog, HemisphereLight, PerspectiveCamera, Scene, Vector3 } from "three";

import { ANVIL_TOP, Anvil } from "./anvil.ts";
import { BlockWords } from "./blockwords.ts";
import { Palette, clamp, lerp, smooth } from "./kit.ts";
import { shadowBox, sunlight } from "./lights.ts";
import { Owned } from "./owned.ts";
import { Burst } from "./particles.ts";
import { env, prop } from "./props.ts";
import { Hero } from "./runner.ts";
import { Sea } from "./sea.ts";
import { Sky } from "./sky.ts";

/** The strike, in seconds: the hammer is up, the sparks fly, the arm is free again. */
const LIFTED = 0.42;
const HIT = 0.5;
const STRUCK = 0.9;

const CHIPS = ["#ff6186", "#fff", "#ffd3df"];
const SPARKS = ["#ff6186", "#ffd3df", "#fff", "#bc9aff"];

const PLACE = new Vector3();

/** Two big things in the sea: the price in blocks, and the anvil at the end of the page. */
export class Monument {
  readonly scene = new Scene();
  readonly pal = new Palette("day");
  /** Where the visitor points, from -1 to 1 across and down the page. The camera follows. */
  lookT: readonly [number, number] = [0, 0];

  readonly #kind: "price" | "end";
  readonly #owned = new Owned();
  readonly #camera = new PerspectiveCamera(24, 1, 1, 1600);
  readonly #fog = new Fog("#fff", 60, 260);
  readonly #sun = this.#owned.add(sunlight("#fff", 2.4, 2048));
  readonly #skylight = this.#owned.add(new HemisphereLight("#fff", "#a7f", 1.4));
  readonly #sky = this.#owned.add(new Sky());
  readonly #sea: Sea;
  readonly #runner = this.#owned.add(new Hero());
  readonly #burst = this.#owned.add(new Burst(320));
  readonly #anvil: Anvil | null = null;
  #blocks: BlockWords | null = null;

  /** The size in blocks that the frame must hold. */
  #fit = { w: 25, h: 28 };
  #runnerSize = 1.5;
  #t = 0;
  #first = true;
  #lookX = 0;
  #lookY = 0;
  #shake = 0;
  /** The height and the vertical speed of the runner on the price. */
  #runnerY = 0;
  #runnerV = 0;
  /** Seconds since the last strike began. */
  #strikeT = 9;
  #struck = false;

  constructor(kind: "price" | "end", lines: readonly string[] = []) {
    this.#kind = kind;
    const { scene } = this;
    const sun = this.#sun;
    const runner = this.#runner;
    scene.fog = this.#fog;
    scene.environment = env.map;
    sun.shadow.normalBias = 0.05;
    this.#sea = this.#owned.add(new Sea({ w: 1600, h: 900, scale: kind === "price" ? 2.4 : 1.6 }));
    scene.add(this.#sky.mesh, this.#sea.mesh, sun, sun.target, this.#skylight);
    scene.add(runner.root, runner.scarf.mesh, this.#burst.mesh);

    if (kind === "price") {
      this.words(lines);
      return;
    }
    this.#anvil = this.#owned.add(new Anvil(scene));
    runner.hold(prop("hammer"));
    this.#sea.mesh.position.y = -1;
    sun.position.set(14, 30, 20);
    shadowBox(sun, { left: -26, right: 26, top: 26, bottom: -16, near: 1, far: 90 });
  }

  /** Builds the price out of other words. Does nothing at the end of the page. */
  words(lines: readonly string[]): void {
    if (this.#kind !== "price") return;
    if (this.#blocks) {
      this.scene.remove(this.#blocks.mesh);
      this.#blocks.dispose();
    }
    this.#blocks = new BlockWords(lines);
    this.scene.add(this.#blocks.mesh);
    const { width, top } = this.#blocks;
    this.#fit = { w: width * 1.12 + 6, h: top + 26 };
    this.#runnerSize = lines.length > 1 ? 3.4 : 3.2;
    this.#sea.mesh.position.y = -2;
    this.#sun.position.set(34, 74, 64);
    const half = width * 0.7;
    shadowBox(this.#sun, { left: -half, right: half, top: 60, bottom: -30, near: 1, far: 220 });
  }

  /** Heats the words and drops them in from above. */
  forge(): void {
    this.#blocks?.forge();
  }

  /** Knocks blocks out of the words. They go back by themselves. */
  smash(x: number, y: number, power = 1): void {
    this.#blocks?.smash(x, y, power);
    this.#burst.spray(x, y, 3, 40, { speed: 26, size: 0.8, life: 0.9, g: -40, colors: CHIPS });
    this.#shake = 1.4;
  }

  /** Brings the hammer down on the anvil. */
  strike(): void {
    this.#strikeT = 0;
    this.#struck = false;
  }

  step(dt: number): void {
    const time = Math.min(dt, 0.04);
    this.#t += time;
    const now = this.#first;
    this.#first = false;
    const ease = (rate: number) => (now ? 1 : 1 - Math.exp(-time * rate));
    this.pal.step(ease(2.6));
    this.#paint(ease(3));
    this.#lookX = lerp(this.#lookX, this.lookT[0], ease(4));
    this.#lookY = lerp(this.#lookY, this.lookT[1], ease(4));

    this.#runner.root.scale.setScalar(this.#runnerSize);
    this.#runner.scarf.scale = this.#runnerSize * 0.9;
    if (this.#blocks) this.#sitOnWords(this.#blocks, time, now, ease(10));
    if (this.#anvil) this.#standOnAnvil(this.#anvil, time, ease);
    this.#burst.step(time);
    this.#shake *= Math.exp(-time * 7);
  }

  /** Aims the camera for a window of this shape. */
  frame(aspect: number): PerspectiveCamera {
    const camera = this.#camera;
    const fit = this.#fit;
    const price = this.#kind === "price";
    const wide = aspect > 1;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const distance = Math.max(fit.h / 2 / tan, fit.w / 2 / (tan * aspect));
    const yaw = price ? -0.13 + this.#lookX * 0.16 : 0.2 + this.#lookX * 0.2;
    const pitch = 0.1 - this.#lookY * 0.05;
    let x = 0;
    let y = wide ? 9.6 : 13;
    if (price) y = (this.#blocks?.top ?? 0) * 0.5 + 6;
    else if (wide) x = -5.6 * Math.min(1.25, aspect / 1.6);

    camera.aspect = aspect;
    camera.position.set(
      x - Math.sin(yaw) * distance + this.#jolt(),
      y + Math.sin(pitch) * distance,
      Math.cos(yaw) * distance,
    );
    camera.lookAt(x, y + this.#jolt(), 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.#fog.near = distance * 1.15;
    this.#fog.far = distance * 3.2;
    this.#sea.fogRange(distance * 1.1, distance * 2.8);
    this.#placeSun(aspect, yaw);
    return camera;
  }

  /** Frees what this monument made for itself. The loaded models stay. */
  dispose(): void {
    this.#owned.dispose();
    this.#blocks?.dispose();
    this.scene.clear();
  }

  #jolt(): number {
    return (Math.random() - 0.5) * this.#shake;
  }

  #placeSun(aspect: number, yaw: number): void {
    const camera = this.#camera;
    const u = this.#sky.uniforms;
    const wide = aspect > 1;
    if (this.#kind === "price") {
      u.uSunAt.value.set(0.55, 0.6);
      u.uSunRadius.value = wide ? 0.3 : 0.16;
    } else {
      u.uSunAt.value.set(wide ? 0.72 : 0.6, 0.6);
      u.uSunRadius.value = wide ? 0.27 : 0.14;
    }
    u.uAspect.value = aspect;
    PLACE.set(
      camera.position.x + 3000 * Math.sin(yaw),
      0,
      camera.position.z - 3000 * Math.cos(yaw),
    ).project(camera);
    u.uHorizonY.value = clamp(PLACE.y * 0.5 + 0.5, 0, 0.8);
  }

  #paint(starsAmount: number): void {
    const { c, name } = this.pal;
    const { uStars } = this.#sky.uniforms;
    this.#fog.color.copy(c.fog);
    this.#sky.paint(c, this.#t);
    uStars.value = lerp(uStars.value, name === "night" ? 0.85 : 0, starsAmount);
    this.#sea.paint(c, this.#t);
    this.#sun.color.copy(c.key);
    this.#sun.intensity = c.keyI * 1.05;
    this.#skylight.color.copy(c.sky);
    this.#skylight.groundColor.copy(c.ground);
    this.#skylight.intensity = c.skyI * 0.62;
    this.scene.environmentIntensity = c.skyI * 0.36;
  }

  /** The runner sits on the last letter, and falls after it when somebody knocks it away. */
  #sitOnWords(blocks: BlockWords, dt: number, now: boolean, blend: number): void {
    const runner = this.#runner;
    const seat = blocks.step(dt, this.pal.c.heat, this.pal.name === "night") + 0.5;
    if (now) this.#runnerY = seat;
    this.#runnerV -= 70 * dt;
    this.#runnerY += this.#runnerV * dt;
    if (this.#runnerY <= seat) {
      this.#runnerY = seat;
      this.#runnerV = Math.max(0, this.#runnerV * -0.2);
    }
    const falling = this.#runnerY > seat + 1.2;
    const y = this.#runnerY - (falling ? 0 : 0.3 * this.#runnerSize);
    runner.root.position.set(blocks.seatX, y, 1.2);
    runner.root.rotation.y = falling ? 1.2 : 0.35;
    runner.play(falling ? "jump" : "sit", this.#t * 2.2, this.#runnerV * 0.3, blend);
    runner.cloth(dt || 0.016, this.#t, -16);
  }

  #standOnAnvil(anvil: Anvil, dt: number, ease: (rate: number) => number): void {
    const runner = this.#runner;
    const t = this.#t;
    this.#strikeT += dt;
    const since = this.#strikeT;
    const striking = since < STRUCK;
    runner.root.position.set(3.4, ANVIL_TOP, 0);
    runner.root.rotation.y = striking ? -1.25 : -0.45;
    if (striking) {
      const phase = since < LIFTED ? 1 - smooth(0, 0.36, since) : smooth(LIFTED, 0.52, since);
      runner.play("strike", phase, 0, ease(26));
    } else {
      runner.play("idle", t * 1.8, 0, ease(6));
    }
    runner.cloth(dt || 0.016, t, 5);
    if (striking && since > HIT && !this.#struck) this.#hit();

    const after = since - HIT;
    const hop = this.#struck ? Math.exp(-after * 2.2) * Math.abs(Math.sin(after * 9)) : 0;
    anvil.paint(this.pal.c, t, hop);
  }

  #hit(): void {
    this.#struck = true;
    this.#shake = 0.7;
    const { x, y, z } = this.#runner.tip(PLACE);
    const sparks = { speed: 15, size: 0.34, life: 1.4, up: 0.55, g: -20, colors: SPARKS };
    this.#burst.spray(x, y, z, 90, sparks);
  }
}
