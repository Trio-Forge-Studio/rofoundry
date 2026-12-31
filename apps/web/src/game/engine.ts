import { PerspectiveCamera, Vector3 } from "three";

import { compose } from "./ask.ts";
import { copyNames, type Game, type PageState, type ViewName } from "./game.ts";
import { IconRow, makeIcons } from "./icons.ts";
import { clamp, lerp } from "./kit.ts";
import { Painter, type Layer } from "./painter.ts";
import { load, loadRest, makeEnv, ready, rest } from "./props.ts";
import { drawSound } from "./sounds.ts";
import { Monument, Stage } from "./stage.ts";
import { World, type Shot } from "./world.ts";

/** What a photograph in the play test waits for. */
export type Moment = "gap" | "check" | "bar" | "dragon" | "any";

/** What the page asks of the 3D game. */
export interface EngineControls {
  say: (text: string) => void;
  jump: () => void;
  play: (on: boolean) => void;
  photograph: (canvas: HTMLCanvasElement, index: number, moment: Moment) => Promise<void>;
  celebrate: () => void;
  /** Loads what can follow the first picture. */
  finish: () => Promise<void>;
  dispose: () => void;
  /** Holds the animation at `head`, from 0 to 1. */
  scrub: (head: number) => void;
}

interface View {
  name: ViewName;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** The graphics card is getting the first picture ready, or has it. */
  warm: "cold" | "warming" | "ready";
}

interface Photo {
  canvas: HTMLCanvasElement;
  shot: Shot;
  until: number;
  moment: Moment;
  done: () => void;
}

// Where each picture's camera stands, for a tall frame and for a wide one.
const shots = {
  hero: {
    tall: { w: 11, h: 24, yaw: 0.3, pitch: 0.07, ox: -1, oy: 4.3, titan: [0.52, 0.2], sunR: 0.1 },
    wide: { w: 19, h: 19.5, yaw: 0.3, pitch: 0.065, ox: -6, oy: 2.7, titan: [0.36, 0] },
  },
  desk: {
    tall: { w: 10, h: 17, yaw: -0.45, pitch: 0.1, ox: 1, oy: 4.6, titan: [0.4, 0.16], sunR: 0.1 },
    wide: {
      w: 20,
      h: 12.5,
      yaw: -0.4,
      pitch: 0.09,
      ox: -4.6,
      oy: 3.4,
      titan: [0.3, 0.1],
      sunR: 0.24,
    },
  },
  copy: {
    tall: { w: 9, h: 14, yaw: 0.42, pitch: 0.12, ox: 0.4, oy: 2.6, titan: [0.4, 0.1], sunR: 0.13 },
    wide: { w: 14, h: 12, yaw: 0.42, pitch: 0.12, ox: -0.4, oy: 3.2, titan: [0.45, 0.1] },
  },
  device: {
    tall: { w: 9, h: 17, yaw: 0.62, pitch: 0.16, ox: 0.6, oy: 2.6, titan: [0.3, 0.2], sunR: 0.1 },
    wide: { w: 18, h: 14, yaw: 0.62, pitch: 0.16, ox: 1, oy: 2.4, titan: [0.4, 0.05] },
  },
  split: {
    tall: { w: 11, h: 18, yaw: 0, pitch: 0.08, ox: 0, oy: 2, titan: [0.3, 0.16], sunR: 0.1 },
    wide: { w: 21, h: 16, yaw: 0.02, pitch: 0.08, ox: 0.6, oy: 2, titan: [0.42, 0.06] },
  },
} as const satisfies Record<string, { tall: Shot; wide: Shot }>;
const shotOf = (place: keyof typeof shots, aspect: number): Shot =>
  aspect < 0.9 ? shots[place].tall : shots[place].wide;

const photoShots: readonly Shot[] = [
  { w: 14, h: 11.5, yaw: 0.35, pitch: 0.08, ox: -0.5, oy: 2.6 },
  { w: 20, h: 16, yaw: -0.55, pitch: 0.16, ox: 1, oy: 2.4, titan: [0.3, 0.1] },
  { w: 11, h: 9.5, yaw: -0.75, pitch: 0.05, ox: -0.6, oy: 2.9, titan: [0.4, 0.1] },
  { w: 24, h: 18, yaw: 0.75, pitch: 0.34, ox: 2, oy: 1.5, titan: [0.2, 0.4] },
];

const narrow = "(max-width: 900px)";
/** The price as it stands in blocks: on one line, or with the cents below on a phone. */
function priceLines({ price }: Game) {
  const cents = price.search(/[.,]\d\d/);
  return matchMedia(narrow).matches ? [price.slice(0, cents), price.slice(cents)] : [price];
}

class Engine implements EngineControls {
  readonly #game: Game;
  readonly #painter: Painter;
  readonly #stop = new AbortController();
  readonly #world: World;
  readonly #stage: Stage;
  readonly #copies: (World | undefined)[] = [];
  readonly #copyRates = [0, 0, 0];
  #live: World | undefined;
  #price: Monument | undefined;
  #end: Monument | undefined;
  readonly #cameras = new Map<string, PerspectiveCamera>();
  readonly #views = new Map<ViewName, View>();
  readonly #visible = new Set<ViewName>();
  readonly #wanted = new Set<ViewName>();
  readonly #built = new Set<ViewName>(["hero", "desk", "device", "bench"]);
  #building = Promise.resolve();
  #photos: Photo[] = [];
  #icons: ReturnType<typeof makeIcons> | undefined;
  readonly #iconRow = new IconRow();
  #drag: { x: number; y: number } | undefined;
  /** The copy that plays, one at a time, and when the next takes over. */
  #lively = 0;
  #livelyUntil = 0;
  #cut = 0;
  #quality = Math.min(devicePixelRatio || 1, 1.75);
  #frame = 0;
  #frameTime = 0;
  #last = 0;
  #request = 0;
  #queued = false;
  #startCoins = 0;
  #seen: PageState;

  constructor(game: Game, painter: Painter) {
    this.#game = game;
    this.#painter = painter;
    this.#seen = game.state;
    this.#world = new World({ shadow: 2048, name: game.text.play.you });
    this.#stage = new Stage();
    this.#world.setState(compose(game.state.changes), true);
    if (game.still) this.#world.settle(5);
    this.#follow(game.state);
    const { signal } = this.#stop;
    signal.addEventListener(
      "abort",
      game.subscribe(() => this.#changed()),
    );
    this.#watch();
    this.#listen();
    if (!game.still) this.#request = requestAnimationFrame(this.#loop);
    painter.renderer.domElement.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        if (!signal.aborted) game.set({ picture: "off" });
        this.#visible.clear();
      },
      { signal },
    );
  }

  /** Loads what can follow the first picture, without stopping the game for it. */
  async finish() {
    const { signal } = this.#stop;
    await loadRest();
    if (signal.aborted) return;
    if (this.#game.still) return this.#redraw();
    for (let friend = this.#world.pals.length; friend < 3; friend++) {
      while (!this.#visible.has("hero") && !this.#visible.has("desk")) {
        if (signal.aborted) return;
        // oxlint-disable-next-line eslint/no-await-in-loop -- Waits until the visitor is back.
        await new Promise((done) => setTimeout(done, 200));
      }
      if (this.#world.pals.length <= friend && ready.friends) this.#world.recruit(3);
      // oxlint-disable-next-line eslint/no-await-in-loop -- Friends join one at a time.
      await new Promise((done) => setTimeout(done, 90));
      // oxlint-disable-next-line eslint/no-await-in-loop -- Friends join one at a time.
      await rest();
    }
    if (!signal.aborted) this.#world.garage();
  }

  dispose() {
    this.#stop.abort();
    cancelAnimationFrame(this.#request);
    for (const photo of this.#photos) photo.done();
    for (const scene of [
      this.#world,
      this.#stage,
      this.#live,
      this.#price,
      this.#end,
      ...this.#copies,
    ])
      scene?.dispose();
    this.#painter.dispose();
  }

  say(text: string) {
    this.#world.say(text, 5);
  }

  jump() {
    this.#world.jump();
    if (!this.#game.still) return;
    this.#world.vy = 2;
    this.#redraw();
  }

  play(on: boolean) {
    const world = this.#world;
    world.auto = !on;
    if (on) {
      this.#startCoins = world.coins;
      world.startX = world.x;
      world.best = 0;
    }
    // Playing needs motion, whatever the visitor's preference: they asked for it.
    if (!this.#game.still) return;
    cancelAnimationFrame(this.#request);
    this.#last = 0;
    if (on) this.#request = requestAnimationFrame(this.#loop);
    else this.#redraw();
  }

  photograph(canvas: HTMLCanvasElement, index: number, moment: Moment) {
    return new Promise<void>((done) => {
      const shot = photoShots[index] ?? { w: 14, h: 11.5, yaw: 0.35, pitch: 0.08, ox: 0, oy: 2.6 };
      const until = performance.now() + (index ? 6000 : 3000);
      this.#photos.push({ canvas, shot, moment, until, done });
      this.#redraw();
    });
  }

  celebrate() {
    this.#live?.setState(compose(this.#game.state.live), true);
    if (this.#game.still) return this.#redraw();
    const { x, camY, burst } = this.#world;
    for (let side = -2; side < 3; side++)
      burst.spray(x + side * 4.5, camY + 6, -2, 40, {
        speed: 9,
        g: -7,
        life: 1.6,
        size: 0.36,
        colors: ["#ff6186", "#ffd3df", "#bc9aff", "#ffd23f"],
      });
  }

  #camera(name: string) {
    let camera = this.#cameras.get(name);
    if (!camera) {
      camera = new PerspectiveCamera();
      this.#cameras.set(name, camera);
    }
    return camera;
  }

  /** Brings the scenes to the state of the page. */
  #changed() {
    const before = this.#seen;
    const { state, still } = this.#game;
    this.#seen = state;
    if (state.changes !== before.changes) {
      const next = compose(state.changes);
      this.#world.setState(next, still);
      this.#copies.forEach((copy, index) => copy?.setState(this.#game.copyState(index), still));
      this.#price?.pal.set(next.time, still);
      this.#end?.pal.set(next.time, still);
    }
    this.#follow(state);
    // The numbers alone redraw nothing.
    if (state.coins === before.coins && state.distance === before.distance) this.#redraw();
  }

  #follow(state: PageState) {
    const stage = this.#stage;
    if (state.model !== stage.name) stage.show(state.model);
    stage.mode = state.bench;
    stage.clip = state.clip;
    stage.playing = state.clipRunning && !this.#game.still;
    if (state.effect !== stage.effect) {
      stage.effect = state.effect;
      stage.next = 0;
    }
    if (this.#game.still) this.#cut = state.split;
  }

  #watch() {
    const { signal } = this.#stop;
    const sizes = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const view = [...this.#views.values()].find(({ canvas }) => canvas === target);
        if (view) this.#measure(view);
      }
      this.#redraw();
    });
    const places = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const view = [...this.#views.values()].find(({ canvas }) => canvas === target);
          if (!view) continue;
          if (isIntersecting) this.#enter(view.name);
          else {
            this.#wanted.delete(view.name);
            this.#visible.delete(view.name);
          }
        }
        this.#redraw();
      },
      { rootMargin: "60px" },
    );
    for (const [name, canvas] of this.#game.views) {
      const context = canvas.getContext("2d");
      if (!context) continue;
      const view: View = { name, canvas, context, width: 0, height: 0, warm: "cold" };
      this.#measure(view);
      this.#views.set(name, view);
      sizes.observe(canvas);
      places.observe(canvas);
    }
    signal.addEventListener("abort", () => {
      sizes.disconnect();
      places.disconnect();
    });
  }

  #measure(view: View) {
    view.width = view.canvas.clientWidth;
    view.height = view.canvas.clientHeight;
  }

  // Scenes are built one at a time, as they come into view.
  #enter(name: ViewName) {
    this.#wanted.add(name);
    if (this.#built.has(name)) {
      this.#visible.add(name);
      return;
    }
    const build = () => {
      if (this.#stop.signal.aborted || this.#built.has(name)) return;
      this.#built.add(name);
      this.#build(name);
      if (this.#wanted.has(name)) this.#visible.add(name);
    };
    if (this.#game.still) build();
    else this.#building = this.#building.then(rest).then(build);
  }

  #build(name: ViewName) {
    const { still, state } = this.#game;
    const { time } = compose(state.changes);
    if (name === "split") {
      this.#live = new World({ shadow: 1024, name: this.#game.text.play.you });
      this.#live.setState(compose(state.live), true);
    } else if (name === "price" || name === "end") {
      const monument = new Monument(name, name === "price" ? priceLines(this.#game) : undefined);
      monument.pal.set(time, true);
      if (still) for (let i = 0; i < 150; i++) monument.step(1 / 60);
      else if (name === "price") monument.forge();
      if (name === "price") this.#price = monument;
      else this.#end = monument;
    } else if (name.startsWith("copy")) {
      const index = Number(name.slice(4));
      const copy = new World({ seed: 3, shadow: 1024, name: this.#game.text.play.you });
      copy.setState(this.#game.copyState(index), true);
      copy.lead = 10;
      if (still) copy.settle(4 + index);
      else copy.start(5 + index * 2);
      this.#copies[index] = copy;
    }
  }

  #listen() {
    const { signal } = this.#stop;
    const game = this.#game;
    const on = <Type extends keyof HTMLElementEventMap>(
      name: ViewName,
      type: Type,
      handle: (event: HTMLElementEventMap[Type]) => void,
    ) => game.views.get(name)?.addEventListener(type, handle, { signal });

    on("hero", "pointerdown", ({ pointerType }) => {
      if (pointerType === "mouse" || game.state.playing) this.jump();
    });
    // A finger that scrolls must not jump, so a touch counts only once it ends as a tap.
    on("hero", "click", (event) => {
      const touch = event instanceof PointerEvent && event.pointerType === "touch";
      if (touch && !game.state.playing) this.jump();
    });
    on("desk", "click", () => this.jump());
    for (const [index, name] of copyNames.entries()) {
      on(name, "click", () => this.#copies[index]?.jump());
      on(name, "pointerenter", () => {
        this.#lively = index;
        this.#livelyUntil = performance.now() + 4000;
      });
    }
    on("price", "click", (event) => {
      const [x, y] = this.#place(this.#price, event);
      if (!game.still) this.#price?.smash(x, y);
    });
    on("end", "click", () => {
      if (!game.still) this.#end?.strike();
    });
    addEventListener(
      "pointermove",
      ({ clientX, clientY }) => {
        const look: [number, number] = [
          (clientX / innerWidth) * 2 - 1,
          (clientY / innerHeight) * 2 - 1,
        ];
        if (this.#price) this.#price.lookT = look;
        if (this.#end) this.#end.lookT = look;
      },
      { passive: true, signal },
    );
    matchMedia(narrow).addEventListener("change", () => this.#price?.words(priceLines(game)), {
      signal,
    });
    this.#listenToBench(on);
  }

  #listenToBench(
    on: (
      name: ViewName,
      type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
      handle: (event: PointerEvent) => void,
    ) => void,
  ) {
    const stage = this.#stage;
    on("bench", "pointerdown", (event) => {
      const canvas = this.#game.views.get("bench");
      if (!canvas) return;
      if (stage.mode === "model") {
        this.#drag = { x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
      }
      if (stage.mode !== "effect") return;
      const box = canvas.getBoundingClientRect();
      const unit = 6.4 / box.height;
      if (stage.effect === "portal") stage.fire();
      else
        stage.fire(
          (event.clientX - box.left - box.width / 2) * unit,
          0.6 - (event.clientY - box.top - box.height / 2) * unit,
        );
      stage.next = 2.6;
    });
    on("bench", "pointermove", ({ clientX, clientY }) => {
      if (!this.#drag) return;
      const across = clientX - this.#drag.x;
      stage.spin += across * 0.011;
      stage.spinV = clamp(across * 0.6, -9, 9);
      stage.tilt = clamp(stage.tilt + (clientY - this.#drag.y) * 0.005, -0.5, 0.5);
      this.#drag = { x: clientX, y: clientY };
      this.#redraw();
    });
    const release = () => {
      this.#drag = undefined;
    };
    on("bench", "pointerup", release);
    on("bench", "pointercancel", release);
  }

  /** Where a click on a monument lands among its blocks. */
  #place(monument: Monument | undefined, { currentTarget, clientX, clientY }: MouseEvent) {
    if (!monument || !(currentTarget instanceof HTMLElement)) return [0, 0] as const;
    const box = currentTarget.getBoundingClientRect();
    const camera = monument.frame(box.width / box.height);
    const { position } = camera;
    const ray = new Vector3(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2,
      0.5,
    )
      .unproject(camera)
      .sub(position);
    const reach = (2 - position.z) / ray.z;
    return [position.x + ray.x * reach, position.y + ray.y * reach] as const;
  }

  /** The scenes a view shows, which must move while it is on screen. */
  #scenesOf(name: ViewName): readonly (World | Stage | Monument | undefined)[] {
    switch (name) {
      case "bench":
        return /^(model|anim|effect)$/.test(this.#stage.mode) ? [this.#stage] : [];
      case "split":
        return this.#cut > 0.01 ? [this.#world, this.#live] : [this.#world];
      case "price":
        return [this.#price];
      case "end":
        return [this.#end];
      case "copy0":
      case "copy1":
      case "copy2":
        return [this.#copies[Number(name.slice(4))]];
      default:
        return [this.#world];
    }
  }

  #layers(name: ViewName, aspect: number): { layers: Layer[]; glow: number } {
    const world = this.#world;
    const single = (scene: World | undefined, shot: Shot) => ({
      layers: scene
        ? [{ scene: scene.scene, camera: scene.aim(this.#camera(name), aspect, shot) }]
        : [],
      glow: scene?.pal.c.bloom ?? 0,
    });
    const monument = (scene: Monument | undefined, strength: number) => ({
      layers: scene ? [{ scene: scene.scene, camera: scene.frame(aspect) }] : [],
      glow: (scene?.pal.c.bloom ?? 0) * strength,
    });
    switch (name) {
      case "hero":
      case "desk":
      case "device":
        return single(world, shotOf(name, aspect));
      case "bench":
        return {
          layers: [{ scene: this.#stage.scene, camera: this.#stage.frame(aspect) }],
          glow: this.#stage.mode === "effect" ? 0.55 : 0,
        };
      case "price":
        return monument(this.#price, 0.8);
      case "end":
        return monument(this.#end, 1);
      case "split": {
        const shot = shotOf("split", aspect);
        const update = {
          scene: world.scene,
          camera: world.aim(this.#camera("split"), aspect, shot),
        };
        const live = this.#live;
        if (!live || this.#cut <= 0.01) return { layers: [update], glow: world.pal.c.bloom };
        const camera = live.aim(this.#camera("live"), aspect, shot);
        return {
          layers: [
            { ...update, from: this.#cut, to: 1 },
            { scene: live.scene, camera, from: 0, to: this.#cut },
          ],
          glow: Math.min(world.pal.c.bloom, live.pal.c.bloom),
        };
      }
      default:
        return single(this.#copies[Number(name.slice(4))], shotOf("copy", aspect));
    }
  }

  #draw(view: View, time: number) {
    if (view.width < 4) return;
    const width = Math.max(2, Math.round(view.width * this.#quality));
    const height = Math.max(2, Math.round(view.height * this.#quality));
    const { canvas, context } = view;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const { still, state } = this.#game;
    if (view.name === "bench") {
      if (state.bench === "thumb") return;
      if (state.bench === "sound") return drawSound(context, width, height, time);
      if (state.bench === "icon") {
        this.#icons ??= makeIcons(this.#painter, this.#stage);
        this.#iconRow.draw(context, width, height, this.#icons, state.model, { time, still });
        return;
      }
    }
    const { layers, glow } = this.#layers(view.name, width / height);
    if (!still && view.warm === "cold") {
      view.warm = "warming";
      const compiled = layers.map(({ scene, camera }) =>
        this.#painter.renderer.compileAsync(scene, camera),
      );
      void Promise.allSettled(compiled).then(() => {
        view.warm = "ready";
      });
    }
    // The still picture stays up while the graphics card gets the first frame ready.
    if (!still && view.warm !== "ready") return;
    this.#painter.draw(context, width, height, layers, glow);
    canvas.dataset.drawn = "";
  }

  #ready(photo: Photo) {
    const world = this.#world;
    switch (photo.moment) {
      case "gap":
        return !world.ground && world.floor(world.x) === null && !world.fallT;
      case "check":
      case "bar":
        return world.near(photo.moment);
      case "dragon":
        return world.sees(this.#camera("photo"), photo.shot);
    }
    return !world.fallT;
  }

  #takePhotos() {
    const [photo] = this.#photos;
    if (!photo) return;
    if (!this.#game.still && !this.#ready(photo) && performance.now() < photo.until) return;
    this.#photos.shift();
    const { width, height } = photo.canvas;
    const context = photo.canvas.getContext("2d");
    const world = this.#world;
    const camera = world.aim(this.#camera("photo"), width / height, photo.shot);
    if (context)
      this.#painter.draw(
        context,
        width,
        height,
        [{ scene: world.scene, camera }],
        world.pal.c.bloom,
      );
    photo.done();
  }

  readonly #loop = (now: number) => {
    this.#request = requestAnimationFrame(this.#loop);
    const elapsed = this.#last ? (now - this.#last) / 1000 : 0;
    this.#last = now;
    if (elapsed <= 0 || (!this.#visible.size && !this.#photos.length)) return;
    this.#adapt(elapsed);
    const step = Math.min(elapsed, 0.05);
    this.#slide(step);
    this.#move(step, now);
    this.#takePhotos();
    for (const name of this.#visible) {
      const view = this.#views.get(name);
      if (view) this.#draw(view, now / 1000);
    }
    this.#report();
  };

  // Drops resolution, never frames, on slower machines.
  #adapt(elapsed: number) {
    if (++this.#frame < 40 || elapsed > 0.2) return;
    this.#frameTime = lerp(this.#frameTime, elapsed, 0.04);
    if (this.#frameTime < 0.0235 || this.#quality <= 0.65) return;
    this.#quality = Math.max(0.65, this.#quality * 0.86);
    this.#frameTime = 0.016;
  }

  /** Eases the line between the live game and the update to where the page wants it. */
  #slide(step: number) {
    const { split, approving } = this.#game.state;
    this.#cut = lerp(this.#cut, split, 1 - Math.exp(-step * (approving ? 6 : 14)));
    this.#game.views
      .get("split")
      ?.parentElement?.style.setProperty("--split", `${this.#cut * 100}%`);
  }

  #move(step: number, now: number) {
    const scenes = new Set([...this.#visible].flatMap((name) => this.#scenesOf(name)));
    if (scenes.delete(this.#world) || this.#photos.length) this.#world.step(step);
    if (now > this.#livelyUntil) {
      this.#lively = (this.#lively + 1) % copyNames.length;
      this.#livelyUntil = now + 5000;
    }
    copyNames.forEach((name, index) => {
      const copy = this.#copies[index];
      const goal = index === this.#lively ? 1 : 0;
      const rate = lerp(this.#copyRates[index] ?? 0, goal, 1 - Math.exp(-step * 6));
      this.#copyRates[index] = rate;
      const view = this.#views.get(name);
      if (copy && scenes.delete(copy) && (rate > 0.02 || view?.warm !== "ready"))
        copy.step(step * rate);
    });
    if (this.#live && scenes.delete(this.#live)) {
      this.#live.copy(this.#world);
      this.#live.step(step, true);
    }
    for (const scene of scenes)
      if (scene === this.#stage) scene.step(step, Boolean(this.#drag));
      else scene?.step(step);
  }

  /** Tells the page what the game counts. */
  #report() {
    const world = this.#world;
    const game = this.#game;
    if (game.state.playing && !this.#visible.has("hero")) game.play(false);
    game.set({
      coins: game.state.playing ? world.coins - this.#startCoins : world.coins,
      ...(game.state.playing ? { distance: Math.max(0, Math.floor(world.x - world.startX)) } : {}),
    });
    if (game.state.bench === "anim" && this.#stage.playing) {
      const timeline = document.getElementById("timeline");
      if (timeline instanceof HTMLInputElement) timeline.value = String(this.#stage.head);
    }
  }

  scrub(head: number) {
    this.#stage.head = head;
    this.#redraw();
  }

  /** Without motion, draws only when something changed. */
  #redraw() {
    if (!this.#game.still || this.#game.state.playing || this.#queued) return;
    this.#queued = true;
    requestAnimationFrame(() => {
      this.#queued = false;
      if (this.#stop.signal.aborted) return;
      this.#world.first = true;
      this.#world.paint(0);
      this.#takePhotos();
      for (const name of this.#visible) {
        const view = this.#views.get(name);
        if (!view || view.width < 4) continue;
        const aspect = view.width / view.height;
        this.#layers(name, aspect);
        for (const scene of this.#scenesOf(name)) {
          if (scene instanceof World) {
            if (scene === this.#live) scene.copy(this.#world);
            scene.first = true;
            scene.paint(0);
          } else scene?.step(0, true);
        }
        this.#draw(view, 3);
      }
    });
  }
}

/** Starts the 3D game on the page's canvases. Resolves to null where WebGL is missing. */
export async function startEngine(game: Game, signal: AbortSignal): Promise<EngineControls | null> {
  let painter: Painter;
  try {
    painter = new Painter();
  } catch {
    return null;
  }
  try {
    await load();
    // The names and bubbles in the game are drawn with the page's fonts.
    await document.fonts.ready;
    if (signal.aborted) {
      painter.dispose();
      return null;
    }
    makeEnv(painter.renderer);
    return new Engine(game, painter);
  } catch (error) {
    console.warn("The 3D pictures could not start", error);
    painter.dispose();
    return null;
  }
}
