import { Color } from "three";

import type { GameState } from "./state.ts";

export const TAU = Math.PI * 2;

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Eases from 0 to 1 while `value` goes from `from` to `to`. */
export function smooth(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** A number from 0 to 1 that looks random and is always the same for the same input. */
export function hash(a: number, b = 0, c = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Goes from 0 to 1 and a little past it on the way. */
export function backOut(t: number): number {
  const overshoot = 1.2;
  const u = t - 1;
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u;
}

const COLOR_KEYS = [
  "top",
  "horizon",
  "fog",
  "sun",
  "halo",
  "seaA",
  "seaB",
  "seaC",
  "seaD",
  "stoneA",
  "cap",
  "titan",
  "heat",
  "key",
  "sky",
  "ground",
] as const;
const LEVEL_KEYS = ["keyI", "skyI", "bloom"] as const;

type ColorKey = (typeof COLOR_KEYS)[number];
type Levels = Record<(typeof LEVEL_KEYS)[number], number>;
type Time = GameState["time"];

/** `keyI` and `skyI` are how strong the sun and the sky light are. */
export type PaletteColors = Record<ColorKey, Color> & Levels;

const PALETTES: Record<Time, Record<ColorKey, string> & Levels> = {
  day: {
    top: "#3fa9ff",
    horizon: "#a9dcff",
    fog: "#b4e0ff",
    sun: "#fffdf2",
    halo: "#ffffff",
    seaA: "#1f8df0",
    seaB: "#36a2fa",
    seaC: "#5cbcff",
    seaD: "#c9efff",
    stoneA: "#6a4ae0",
    cap: "#8f6bff",
    titan: "#8a63ff",
    heat: "#ff4f86",
    key: "#fff8ea",
    sky: "#eaf6ff",
    ground: "#7fb2e0",
    keyI: 3,
    skyI: 1.5,
    bloom: 0.05,
  },
  sunset: {
    top: "#efe0f7",
    horizon: "#dc9df0",
    fog: "#d3a9f2",
    sun: "#fff3df",
    halo: "#ffc6c0",
    seaA: "#a56fe0",
    seaB: "#c086ea",
    seaC: "#dc9deb",
    seaD: "#ffd9e4",
    stoneA: "#7450c4",
    cap: "#c79cf6",
    titan: "#c495ea",
    heat: "#ff6a62",
    key: "#ffdcc4",
    sky: "#f6dcff",
    ground: "#7a48c0",
    keyI: 2.7,
    skyI: 1.4,
    bloom: 0.22,
  },
  night: {
    top: "#11111d",
    horizon: "#4a3490",
    fog: "#30235f",
    sun: "#efe6ff",
    halo: "#8f6cf0",
    seaA: "#2b1c60",
    seaB: "#38257a",
    seaC: "#4a3396",
    seaD: "#7d5fd6",
    stoneA: "#57469a",
    cap: "#9482dc",
    titan: "#46338a",
    heat: "#ff4f86",
    key: "#cdb6ff",
    sky: "#8a74dd",
    ground: "#d2558f",
    keyI: 1.9,
    skyI: 1.15,
    bloom: 0.32,
  },
};

const GOAL = new Color();

/** The colours of a time of day. They drift towards the time last set, one `step` at a time. */
export class Palette {
  name: Time;
  readonly c: PaletteColors = {
    top: new Color(),
    horizon: new Color(),
    fog: new Color(),
    sun: new Color(),
    halo: new Color(),
    seaA: new Color(),
    seaB: new Color(),
    seaC: new Color(),
    seaD: new Color(),
    stoneA: new Color(),
    cap: new Color(),
    titan: new Color(),
    heat: new Color(),
    key: new Color(),
    sky: new Color(),
    ground: new Color(),
    keyI: 0,
    skyI: 0,
    bloom: 0,
  };

  constructor(name: Time = "day") {
    this.name = name;
    this.step(1);
  }

  set(name: Time, now = false): void {
    this.name = name;
    if (now) this.step(1);
  }

  /** `amount` is how much of the way to go: 1 arrives. */
  step(amount: number): void {
    const goal = PALETTES[this.name];
    for (const key of COLOR_KEYS) this.c[key].lerp(GOAL.set(goal[key]), amount);
    for (const key of LEVEL_KEYS) this.c[key] = lerp(this.c[key], goal[key], amount);
  }
}
