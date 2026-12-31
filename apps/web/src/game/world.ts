import {
  Euler,
  Fog,
  HemisphereLight,
  type InstancedMesh,
  Matrix4,
  Mesh,
  type PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
} from "three";

import { Backdrop } from "./backdrop.ts";
import { Course, type Platform, arrival, sinking } from "./course.ts";
import { Dragon } from "./dragon.ts";
import { Grove } from "./grove.ts";
import { instances, sendInstances } from "./instances.ts";
import { Kart } from "./kart.ts";
import { Palette, backOut, clamp, lerp, smooth } from "./kit.ts";
import { shadowBox, sunlight } from "./lights.ts";
import { Obby } from "./obby.ts";
import { Owned } from "./owned.ts";
import { Burst } from "./particles.ts";
import { env, prop, ready } from "./props.ts";
import { Rain } from "./rain.ts";
import { Hero, Runner } from "./runner.ts";
import { Sea } from "./sea.ts";
import { solid } from "./solid.ts";
import { BASE, FRIENDS, type GameState } from "./state.ts";
import { Tag } from "./tag.ts";

/** How to look at the world: a frame of `w` by `h` blocks round the runner, moved by `ox` and `oy`. */
export type Shot = {
  w: number;
  h: number;
  yaw: number;
  pitch: number;
  ox: number;
  oy: number;
  /** Where the great anvil stands in the frame, from -1 to 1. */
  titan?: readonly [number, number];
  /** The radius of the sun, as a share of the height of the frame. */
  sunR?: number;
};

interface WorldOptions {
  /** Picks the course. */
  seed?: number;
  /** The width of the shadow map in pixels. */
  shadow?: number;
  /** The name over the runner. */
  name?: string;
}

interface Friend {
  runner: Runner;
  tag: Tag;
  /** Frames left to draw it too small to see. */
  warm: number;
  z: number;
  size: number;
}

/** Where the runner was. Friends and the duck follow these. */
interface Step {
  x: number;
  y: number;
  ground: boolean;
  vy: number;
}

const SEA = -8.5;
const GRAVITY = 27;
const RUN = 5.6;
const FOV = 26;
const TRAIL_LENGTH = 420;
const MAX_COINS = 24;
const TITAN_AT = [0.5, 0.04] as const;
const PHOTO_ASPECT = 640 / 528;

/** The lane and the size of each friend. */
const FRIEND_LOOKS = [
  { z: -1, size: 0.92 },
  { z: 1, size: 1 },
  { z: -0.4, size: 0.95 },
] as const;

const DUST = ["#fff", "#e5dcff"];
const SPLASH = ["#ff5a83", "#7c55e8", "#ffd0ae", "#fff"];
const GLITTER = ["#ffd23f", "#fff0a8"];
const FIREWORKS = [
  ["#ff6186", "#ffd3df"],
  ["#ffd23f", "#fff6c9"],
  ["#48d3ef", "#fff"],
  ["#bc9aff", "#fff"],
];

const MATRIX = new Matrix4();
const TURN = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3();
const STANDING: Step = { x: 0, y: 0, ground: true, vy: 0 };

/** The game: a runner, and a bridge that forges itself ahead and crumbles behind. */
export class World {
  readonly scene = new Scene();
  readonly pal = new Palette("day");
  readonly chat = new Tag("chat");
  readonly burst = new Burst(200);
  readonly pals: Friend[] = [];
  readonly course: Course;
  state: GameState = { ...BASE };

  x = 0;
  y = 0;
  vy = 0;
  ground = true;
  /** Seconds until the runner is back after a fall, or 0. */
  fallT = 0;
  /** Plays by itself. */
  auto = true;
  startX = 0;
  /** The furthest distance from `startX`. */
  best = 0;
  coins = 0;
  /** The height the camera follows. */
  camY = 0;
  /** How far ahead and behind the course is built. */
  lead = 17;
  trailLen = 12;
  /** The next frame shows the state as it is, without easing towards it. */
  first = true;
  t = 0;
  /** How much of a quick change to make in this frame, from 0 to 1. */
  quick = 1;

  readonly #owned = new Owned();
  readonly #fog = new Fog("#fff", 46, 185);
  readonly #sun = sunlight("#fff", 2.4, 1024);
  readonly #skylight = new HemisphereLight("#fff", "#a7f", 1.4);
  readonly #sea = new Sea({ scale: 2.6 });
  readonly #backdrop = new Backdrop(this.scene);
  readonly #material = solid({ vertexColors: true, roughness: 0.5 });
  readonly #obby = new Obby(this.scene, this.#material);
  readonly #gold: InstancedMesh;
  readonly #trees = new Grove(this.scene, this.#material, {
    kind: "pine",
    seed: 5,
    chance: 0.22,
    scale: 0.95,
  });
  readonly #gems = new Grove(this.scene, this.#material, {
    kind: "crystal",
    seed: 4,
    chance: 0.2,
    scale: 0.7,
  });
  readonly #runner = new Hero();
  readonly #nameTag = new Tag("name");
  #kart: Kart | null = null;
  #duck: Mesh | null = null;
  #dragon: Dragon | null = null;
  #rain: Rain | null = null;

  /** Radians round the loop of the run. */
  #phase = 0;
  #jumps = 0;
  /** Seconds since the last jump or landing. */
  #air = 0;
  #shake = 0;
  #trail: Step[] = [];
  /** The coins that are gone. */
  #taken = new Set<number>();
  #size = 1;
  #dragonNear = 0;
  #kartWarm = 0;
  #chatT = 0;
  #chatAge = 0;
  /** Half the width of the widest shot aimed since the last frame. */
  #widest = 0;

  constructor({ seed = 3, shadow = 1024, name = "You" }: WorldOptions = {}) {
    this.course = new Course(seed);
    this.start(6);

    const { scene } = this;
    const sun = this.#sun;
    const runner = this.#runner;
    scene.fog = this.#fog;
    scene.environment = env.map;
    sun.shadow.mapSize.set(shadow, shadow);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    shadowBox(sun, { left: -24, right: 24, top: 22, bottom: -18, near: 1, far: 90 });
    this.#sea.mesh.position.y = SEA;

    const goldMaterial = solid({
      vertexColors: true,
      roughness: 0.35,
      emissive: "#ffb020",
      emissiveIntensity: 0.18,
    });
    this.#gold = instances(prop("coin"), goldMaterial, MAX_COINS);
    runner.root.rotation.order = "ZYX";
    runner.scarf.reset(this.x, this.y + 2, 0);
    this.#nameTag.set(name);
    this.chat.sprite.visible = false;
    scene.add(sun, sun.target, this.#skylight, this.#sea.mesh, this.#gold);
    scene.add(runner.root, runner.scarf.mesh);
    scene.add(this.#nameTag.sprite, this.chat.sprite, this.burst.mesh);

    this.#owned.addAll(sun, this.#skylight, this.#sea, this.#backdrop, this.#obby);
    this.#owned.addAll(this.#material, goldMaterial, this.#gold, this.#trees, this.#gems);
    this.#owned.addAll(runner, this.#nameTag, this.chat, this.burst);
  }

  /** Puts the runner on a platform, counted from the start of the course. */
  start(platform: number): void {
    const { a, h } = this.course.platform(platform);
    this.x = a + 2.5;
    this.startX = this.x;
    this.y = h;
    this.camY = h;
  }

  /** Shows a chat bubble over the runner. */
  say(text: string, secs = 4.5): void {
    this.chat.set(text);
    this.#chatT = secs;
    this.#chatAge = 0;
  }

  rename(name: string): void {
    this.#nameTag.set(name);
  }

  /** `now` skips the change from the old state to the new one. */
  setState(state: GameState, now = false): void {
    const old = this.state;
    this.state = { ...state };
    if (state.time !== this.pal.name) this.pal.set(state.time, now);
    this.course.setHard(state.hard, this.x);
    if (state.hat !== old.hat) this.#runner.hat(state.hat ? prop(state.hat) : null);
    if (state.scarf !== old.scarf) this.#runner.tint(state.scarf);
    if (state.sign !== old.sign) this.#obby.setSign(state.sign, this.x + (now ? -4 : 3));
    if (now) this.first = true;
  }

  /** Puts this runner in the place of the runner of another world, on the same course. */
  copy(world: World): void {
    this.x = world.x;
    this.y = world.y;
    this.vy = world.vy;
    this.#phase = world.#phase;
    this.ground = world.ground;
    this.#jumps = world.#jumps;
    this.auto = world.auto;
    this.#air = world.#air;
    this.camY = world.camY;
    this.t = world.t;
    this.fallT = world.fallT;
    this.#trail = world.#trail;
    this.#taken = world.#taken;
    this.course.share(world.course);
    this.#runner.scarf.copy(world.#runner.scarf);
  }

  /** Jumps, once more in the air. Says whether it could. */
  jump(): boolean {
    if (this.#jumps >= 2 || this.fallT) return false;
    this.vy = (this.state.gravity < 1 ? 9.2 : 11.2) * (this.#jumps ? 0.92 : 1);
    this.#jumps++;
    this.ground = false;
    this.#air = 0;
    const dust = { speed: 3, size: 0.16, life: 0.5, colors: DUST };
    this.burst.spray(this.x, this.y + 0.2, 0, 4, dust);
    return true;
  }

  /** The height to stand on at `x`, or null over a gap. */
  floor(x: number): number | null {
    return this.course.floor(x);
  }

  /** With `follow`, the runner stays where `copy` put it and only the scene moves on. */
  step(dt: number, follow = false): void {
    const time = Math.min(dt, 0.05);
    this.t += time;
    if (!follow) {
      const parts = Math.max(1, Math.ceil(time / 0.017));
      for (let i = 0; i < parts; i++) this.#simulate(time / parts);
    }
    this.paint(time);
  }

  paint(dt: number): void {
    if (this.#widest) {
      this.lead = clamp(this.#widest * 0.95, 11, 26);
      this.trailLen = clamp(this.#widest * 0.5, 6, 12);
      this.#widest = 0;
    }
    const { state, t, pal } = this;
    const now = this.first;
    this.first = false;
    const ease = (rate: number) => (now ? 1 : 1 - Math.exp(-dt * rate));
    const slow = ease(2.2);
    this.quick = ease(5);
    this.#size = lerp(this.#size, state.size, this.quick);
    this.#dragonNear = lerp(this.#dragonNear, state.dragon ? 1 : 0, ease(1.1));

    pal.step(slow);
    this.#light();
    this.camY = lerp(this.camY, this.course.at(this.x).h, ease(1.5));
    this.#sea.paint(pal.c, t);
    this.#sea.tint(state.sea, ease(3));
    this.#sea.mesh.position.x = this.x;
    this.#backdrop.paint(pal, t, this.x, this.lead, slow);

    this.#obby.draw(this);
    this.#drawRunner(dt);
    this.#drawKart();
    this.#drawFriends();
    this.#drawDuck();
    this.#drawDragon();
    this.#drawCoins();
    this.#trees.draw(state.trees, this, this.course, this.quick);
    this.#gems.draw(state.gems, this, this.course, this.quick);
    this.#drawRain(dt);
    if (state.fireworks && dt && Math.random() < dt * 0.9) this.#firework();
    this.burst.step(dt);
    this.#shake *= Math.exp(-dt * 7);
  }

  /** Gets the kart ready, unseen until somebody asks. */
  garage(): void {
    this.#readyKart();
  }

  /**
   * Gets one friend ready. For the first `warm` frames it is drawn too small to see, so the graphics
   * card has it before it runs in.
   */
  recruit(warm = 0): void {
    const index = this.pals.length;
    const name = FRIENDS[index];
    const look = FRIEND_LOOKS[index];
    if (!name || !look) return;
    const runner = this.#owned.add(new Runner(index + 1));
    const tag = this.#owned.add(new Tag("name")).set(name);
    this.scene.add(runner.root, tag.sprite);
    this.pals.push({ runner, tag, warm, ...look });
  }

  /** Has the runner just come to a checkpoint, or is it over a red bar? */
  near(what: "check" | "bar"): boolean {
    if (this.fallT) return false;
    const { a, check, bar } = this.course.at(this.x);
    if (what === "check") return check && this.ground && this.x > a + 5 && this.x < a + 7;
    return bar !== null && !this.ground && Math.abs(this.x - bar) < 0.4;
  }

  /** Is the dragon's face inside this frame? */
  sees(camera: PerspectiveCamera, shot: Shot): boolean {
    if (!this.#dragon?.mesh.visible) return false;
    this.aim(camera, PHOTO_ASPECT, shot);
    return this.#dragon.faces(camera);
  }

  /** A still worth looking at: runs on, then stops in mid-leap. */
  settle(seconds = 3): void {
    for (let i = 0; i < seconds * 60; i++) this.step(1 / 60);
    for (let i = 0; i < 500; i++) {
      if (!this.ground && this.vy > 0 && this.vy < 3) return;
      this.step(1 / 60);
    }
  }

  /** Aims a camera so the frame of the shot always fits, whatever the shape of the window. */
  aim(camera: PerspectiveCamera, aspect: number, shot: Shot): PerspectiveCamera {
    const { w, h, yaw, pitch, ox, oy, titan = TITAN_AT, sunR = 0.2 } = shot;
    const tan = Math.tan((FOV * Math.PI) / 360);
    const fit = Math.max(h / 2 / tan, w / 2 / (tan * aspect));
    const distance = fit * (1 + Math.max(0, this.#size - 1) * 0.14);
    const flat = distance * Math.cos(pitch);
    const x = this.x + ox + this.#jolt();
    const y = this.camY + oy + this.#jolt();
    camera.fov = FOV;
    camera.aspect = aspect;
    camera.near = 1;
    camera.far = 900;
    camera.position.set(
      x - flat * Math.sin(yaw),
      y + distance * Math.sin(pitch),
      flat * Math.cos(yaw),
    );
    camera.lookAt(x, y, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    this.#fog.near = distance + 12;
    this.#fog.far = distance + 150;
    this.#sea.fogRange(distance + 4, distance + 135);
    this.#widest = Math.max(this.#widest, distance * tan * aspect);
    // On a narrow screen there is no room for the bubble beside the text.
    this.chat.sprite.material.opacity = aspect < 0.9 ? 0 : 1;
    this.#backdrop.frame(camera, { yaw, aspect, titan, sunR }, this.pal.c);
    return camera;
  }

  /** Frees what this world made for itself. The loaded models stay. */
  dispose(): void {
    this.#owned.dispose();
    this.#dragon?.dispose();
    this.#rain?.dispose();
    this.scene.clear();
  }

  #jolt(): number {
    return this.#shake > 0.01 ? (Math.random() - 0.5) * this.#shake : 0;
  }

  #simulate(dt: number): void {
    const { state } = this;
    if (this.fallT) {
      this.fallT = Math.max(0, this.fallT - dt);
      if (!this.fallT) this.#comeBack();
      return;
    }
    const speed = RUN * state.speed * (state.ride ? 1.25 : 1);
    this.x += speed * dt;
    this.#phase += dt * speed * (1.62 / Math.max(0.8, state.size ** 0.6));
    this.#air += dt;
    const platform = this.course.at(this.x);
    const floor = this.floor(this.x);
    this.course.current = platform.index;

    if (this.auto) this.#playAlone(speed, platform);
    if (!this.ground) {
      this.#fly(dt, floor);
    } else if (floor === null) {
      this.ground = false;
      this.#jumps = 1;
      this.vy = 0;
    }

    const { h, bar } = platform;
    if (bar !== null && Math.abs(this.x - bar) < 0.5 && this.y < h + 0.7) this.#out(this.y + 1.6);
    else if (this.y < SEA - 1) this.#out(SEA);
    this.best = Math.max(this.best, Math.floor(this.x - this.startX));
    this.#trail.push({ x: this.x, y: this.y, ground: this.ground, vy: this.vy });
    if (this.#trail.length > TRAIL_LENGTH) this.#trail.shift();
  }

  #playAlone(speed: number, { b, h, bar }: Platform): void {
    if (this.ground) {
      const left = b - this.x;
      const atEdge = left < 0.7 + speed * 0.05;
      const atBar = bar !== null && bar > this.x && bar - this.x < 0.9 + speed * 0.17;
      const forFun = this.state.gravity < 1 && this.#air > 0.3 && left > 4;
      if (atEdge || atBar || forFun) this.jump();
    } else if (this.#jumps === 1 && this.vy < -3 && this.y < h + 1.4) {
      if (this.floor(this.x + speed * 0.2) === null) this.jump();
    }
  }

  #fly(dt: number, floor: number | null): void {
    const before = this.y;
    this.vy -= GRAVITY * this.state.gravity * dt;
    this.y += this.vy * dt;
    if (floor === null || this.vy > 0 || before < floor - 0.7 || this.y > floor) return;
    this.y = floor;
    this.vy = 0;
    this.ground = true;
    this.#jumps = 0;
    this.#air = 0;
    const big = this.state.size > 1.5;
    if (big) this.#shake = 0.5;
    const dust = { speed: big ? 7 : 3, size: 0.2, life: 0.55, colors: DUST };
    this.burst.spray(this.x, floor + 0.1, 0, big ? 16 : 5, dust);
  }

  #out(y: number): void {
    this.fallT = 0.7;
    this.burst.spray(this.x, y, 0, 34, { speed: 8, size: 0.4, life: 0.9, colors: SPLASH });
  }

  /** Drops in from above the next platform. */
  #comeBack(): void {
    const next = this.course.platform(this.course.at(this.x).index + 1);
    this.x = next.a + 2.4;
    this.y = next.h + 8;
    this.vy = 0;
    this.#jumps = 1;
    this.ground = false;
    this.startX = this.x;
    this.#runner.scarf.reset(this.x, this.y + 2, 0);
  }

  /** Where the runner was `distance` ago. */
  #back(distance: number): Step {
    const x = this.x - distance;
    for (let i = this.#trail.length - 1; i >= 0; i--) {
      const step = this.#trail[i];
      if (step && step.x <= x) return step;
    }
    STANDING.x = x;
    STANDING.y = this.floor(x) ?? 0;
    return STANDING;
  }

  #light(): void {
    const { c } = this.pal;
    this.#fog.color.copy(c.fog);
    this.#sun.color.copy(c.key);
    this.#sun.intensity = c.keyI * 0.88;
    this.#sun.position.set(this.x + 13, 27, 15);
    this.#sun.target.position.set(this.x + 1, 0, 0);
    this.#skylight.color.copy(c.sky);
    this.#skylight.groundColor.copy(c.ground);
    this.#skylight.intensity = c.skyI * 0.62;
    this.scene.environmentIntensity = c.skyI * 0.36;
  }

  #drawRunner(dt: number): void {
    const { state } = this;
    const runner = this.#runner;
    const size = this.#size;
    const { root, scarf } = runner;
    const riding = state.ride === "kart";
    const alive = !this.fallT;
    const elapsed = dt || 0.016;
    root.position.set(this.x, this.y + 0.14 + (riding ? 0.2 * size : 0), 0);
    root.scale.setScalar(size);
    root.rotation.y = Math.PI / 2 - (riding ? 0 : 0.5);
    root.visible = alive;
    scarf.mesh.visible = alive;

    const onFoot = this.ground ? "run" : "jump";
    runner.glance = riding ? -0.75 : -0.6;
    runner.play(riding ? "drive" : onFoot, this.#phase, this.vy, 1 - Math.exp(-elapsed * 18));
    scarf.scale = lerp(1, size, 0.55);
    runner.cloth(elapsed, this.t);

    const top = this.y + (riding ? 3.7 : 4.5) * size + (state.hat ? 0.75 * size : 0);
    this.#nameTag.sprite.visible = alive;
    this.#nameTag.at(this.x, top, 0, 0.0092);
    this.#drawChat(dt, top + 0.75, alive);
  }

  #drawChat(dt: number, y: number, alive: boolean): void {
    this.#chatT = Math.max(0, this.#chatT - dt);
    this.#chatAge += dt;
    const leaving = smooth(0, 0.2, this.#chatT);
    const pop = this.#chatT ? backOut(clamp(this.#chatAge * 5)) * leaving : 0;
    this.chat.sprite.visible = pop > 0.01 && alive;
    if (pop > 0.01) this.chat.at(this.x, y, 0, 0.0105, pop);
  }

  #readyKart(): Kart {
    if (!this.#kart) {
      this.#kart = new Kart(this.#material);
      this.#kartWarm = 3;
      this.scene.add(this.#kart.root);
    }
    return this.#kart;
  }

  #drawKart(): void {
    const riding = this.state.ride === "kart";
    const kart = riding ? this.#readyKart() : this.#kart;
    if (!kart) return;
    // Drawn too small to see at first, so the graphics card has it before somebody asks.
    const warming = this.#kartWarm > 0 && !riding;
    if (warming) this.#kartWarm--;
    const tilt = riding && !this.ground ? clamp(this.vy * 0.03, -0.4, 0.4) : 0;
    kart.root.visible = (riding && !this.fallT) || warming;
    kart.root.scale.setScalar(warming ? 0.001 : this.#size);
    kart.root.position.set(this.x, this.y + 0.14, 0);
    kart.root.rotation.set(0, Math.PI / 2, tilt);
    this.#runner.root.rotation.z = tilt;
    kart.roll(this.x);
  }

  /** Friends run the same course, a little later. */
  #drawFriends(): void {
    const { friends } = this.state;
    if (friends && ready.friends && this.pals.length < FRIENDS.length) this.recruit();
    let i = 0;
    for (const friend of this.pals) {
      this.#drawFriend(friend, i, friends);
      i++;
    }
  }

  #drawFriend(friend: Friend, index: number, shown: boolean): void {
    const { runner, tag, z, size } = friend;
    const { root } = runner;
    if (friend.warm > 0) {
      friend.warm--;
      root.position.set(this.x, this.y + 1, 0);
      root.scale.setScalar(0.001);
      root.visible = true;
      tag.sprite.visible = false;
      return;
    }
    root.visible = shown;
    tag.sprite.visible = shown;
    if (!shown) return;
    const { x, y, ground, vy } = this.#back(2.4 + index * 2.2);
    root.position.set(x, y + 0.14, z);
    root.scale.setScalar(size);
    root.rotation.y = Math.PI / 2 - 0.45;
    runner.glance = -0.6;
    runner.play(ground ? "run" : "jump", this.#phase + index * 1.9, vy, 0.4);
    tag.at(x, y + 4.2, z, 0.0082);
  }

  #drawDuck(): void {
    const { pet } = this.state;
    if (pet && !this.#duck) {
      this.#duck = new Mesh(prop("duck"), this.#material);
      this.#duck.castShadow = true;
      this.#duck.scale.setScalar(0.95);
      this.scene.add(this.#duck);
    }
    if (!this.#duck) return;
    const { x, y, ground } = this.#back(1.9);
    const waddle = Math.sin(this.x * 1.3);
    const hop = ground ? Math.abs(waddle) : 0;
    this.#duck.visible = pet;
    this.#duck.position.set(x, y + 0.14 + hop * 0.4, 1.35);
    this.#duck.rotation.set(-0.2 * hop, Math.PI / 2 - 0.35, 0.1 * waddle);
  }

  #drawDragon(): void {
    const near = this.#dragonNear;
    if (near < 0.004 || !ready.dragon) {
      if (this.#dragon) this.#dragon.mesh.visible = false;
      return;
    }
    this.#dragon ??= new Dragon(this.scene, ready.dragon);
    this.#dragon.mesh.visible = true;
    this.#dragon.fly(this.t, near, this, this.camY);
  }

  /** Three coins over every gap. */
  #drawCoins(): void {
    const end = this.x + this.lead + 6;
    let count = 0;
    let before = this.course.at(this.x - 10);
    while (count < MAX_COINS && before.a <= end) {
      const after = this.course.platform(before.index + 1);
      for (let j = 0; j < 3 && count < MAX_COINS; j++) {
        const along = j / 2;
        const x = lerp(before.b, after.a, along);
        const y = Math.max(before.h, after.h) + 2.3 + Math.sin(along * Math.PI) * 0.8;
        if (this.#drawCoin(count, before.index * 10 + j, x, y)) count++;
      }
      before = after;
    }
    sendInstances(this.#gold, count);
  }

  /** Draws a coin, unless it is out of reach or taken, or the runner takes it now. */
  #drawCoin(slot: number, id: number, x: number, y: number): boolean {
    if (this.#taken.has(id)) return false;
    const arrived = arrival(this, x, 1);
    if (arrived <= 0 || sinking(this, x) > 0.4) return false;
    const reach = 2.1 * Math.max(1, this.#size);
    if (!this.fallT && Math.abs(x - this.x) < 0.9 && Math.abs(y - this.y - 1.6) < reach) {
      this.#taken.add(id);
      this.coins++;
      this.burst.spray(x, y, 0, 5, { speed: 3, size: 0.15, life: 0.45, g: -4, colors: GLITTER });
      return false;
    }
    TURN.setFromEuler(ANGLES.set(0, this.t * 1.8 + x * 0.4, 0));
    SCALE.setScalar(Math.max(0.001, backOut(arrived)) * 0.9);
    this.#gold.setMatrixAt(slot, MATRIX.compose(PLACE.set(x, y, 0), TURN, SCALE));
    return true;
  }

  #drawRain(dt: number): void {
    const kind = this.state.rain;
    if (kind && this.#rain?.kind !== kind) {
      if (this.#rain) {
        this.scene.remove(this.#rain.mesh);
        this.#rain.dispose();
      }
      this.#rain = new Rain(kind, this.#material, this.x);
      this.scene.add(this.#rain.mesh);
    }
    if (!this.#rain) return;
    this.#rain.mesh.visible = kind !== null;
    if (kind) this.#rain.fall(dt, this.t, this.x, this.state.gravity, SEA, this.course);
  }

  #firework(): void {
    const colors = FIREWORKS[Math.floor(Math.random() * FIREWORKS.length)] ?? DUST;
    const x = this.x + (Math.random() - 0.35) * 22;
    const y = 7 + Math.random() * 6;
    const z = -8 - Math.random() * 8;
    this.burst.spray(x, y, z, 44, { speed: 9, up: 0.1, g: -5, life: 1.3, size: 0.38, colors });
  }
}
