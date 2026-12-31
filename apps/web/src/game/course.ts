import { clamp, hash } from "./kit.ts";

export interface Platform {
  index: number;
  /** Where it starts and ends. */
  a: number;
  b: number;
  /** The height of its top. */
  h: number;
  check: boolean;
  /** Where its red bar stands, if it has one. */
  bar: number | null;
  /** How far the flag of its checkpoint is raised, once it has been on screen. */
  raised: number | null;
}

/** Which part of the course is built: up to `lead` ahead of `x` and back to `trailLen` behind it. */
export interface Reach {
  readonly x: number;
  readonly lead: number;
  readonly trailLen: number;
}

/** How far a piece at `at` has arrived, from 0 to 1. A `late` piece waits until the runner is closer. */
export function arrival(reach: Reach, at: number, late = 0): number {
  return clamp((reach.lead + 3 - late - (at - reach.x)) / 5);
}

/** How far a piece at `at` has sunk away behind the runner, from 0 to 1. */
export function sinking(reach: Reach, at: number): number {
  return clamp((-reach.trailLen - (at - reach.x)) / 5);
}

const FIRST: Platform = { index: 0, a: 0, b: 10, h: 0, check: false, bar: null, raised: null };

/** Platforms of 8 to 12 studs, a checkpoint on every third, a red bar on some others. It never ends. */
export class Course {
  /** The platform the runner is on. Searches start here. */
  current = 0;
  hard = false;
  readonly #seed: number;
  #platforms: Platform[] = [{ ...FIRST }];

  constructor(seed: number) {
    this.#seed = seed;
  }

  platform(index: number): Platform {
    let found = this.#platforms[index];
    while (!found) {
      this.#extend();
      found = this.#platforms[index];
    }
    return found;
  }

  /** The platform under `x`, or the one before the gap there. */
  at(x: number): Platform {
    let index = Math.min(this.current, this.#platforms.length - 1);
    while (index > 0 && this.platform(index).a > x) index--;
    while (this.platform(index + 1).a <= x) index++;
    return this.platform(index);
  }

  /** The height to stand on at `x`, or null over a gap. */
  floor(x: number): number | null {
    const { a, b, h } = this.at(x);
    return x >= a - 0.35 && x <= b + 0.35 ? h : null;
  }

  /** Changes how wide the gaps are, from the platform after next. */
  setHard(hard: boolean, x: number): void {
    if (hard === this.hard) return;
    this.hard = hard;
    this.#platforms.length = Math.min(this.#platforms.length, this.at(x).index + 2);
  }

  /** Runs on the same platforms as another course from now on. */
  share(other: Course): void {
    this.#platforms = other.#platforms;
    this.current = other.current;
  }

  #extend(): void {
    const index = this.#platforms.length;
    const last = this.#platforms[index - 1] ?? FIRST;
    const a = last.b + (this.hard ? 5 : 3);
    const climb = Math.floor(hash(index, this.#seed, 5) * 3) - 1;
    const check = index % 3 === 0;
    const length = check ? 10 : 8 + 2 * Math.floor(hash(index, this.#seed) * 3);
    const barred = index % 3 === 2 && length >= 10;
    this.#platforms.push({
      index,
      a,
      b: a + length,
      h: clamp(last.h + climb, 0, 2),
      check,
      bar: barred ? a + length / 2 + 0.5 : null,
      raised: null,
    });
  }
}
