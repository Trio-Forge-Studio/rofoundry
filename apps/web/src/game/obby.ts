import {
  Color,
  Euler,
  type InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  type Scene,
  Vector3,
} from "three";

import { type Course, type Platform, type Reach, arrival, sinking } from "./course.ts";
import { RisingBlocks, instances, sendInstances } from "./instances.ts";
import { type Palette, backOut, clamp, hash, lerp } from "./kit.ts";
import { type Lettering, letters } from "./letters.ts";
import { Owned } from "./owned.ts";
import { prop } from "./props.ts";
import { solid } from "./solid.ts";
import type { GameState } from "./state.ts";

const TONES = ["#8b5cff", "#ffcc1f", "#35c95a", "#ff6fae", "#22b4ff", "#ff8a1f"].map(
  (tone) => new Color(tone),
);
const MAX_CHECKPOINTS = 5;
const MAX_BARS = 5;

const PAD_OFF = new Color("#fff");
const PAD_ON = new Color("#3ddc6a");
const MARK_OFF = new Color("#b79bf0");
const MARK_ON = new Color("#fff");
const FLAG_OFF = new Color("#e6dcfb");
const FLAG_ON = new Color("#ff5a83");
const SIGN_BOTTOM = new Color("#ff5c84");
const SIGN_TOP = new Color("#ffd3df");

const STUD_SIZE = new Vector3(1, 1, 1);
const BLOCK_SIZE = new Vector3(2.02, 0.95, 3.1);
const SIGN_SIZE = new Vector3();

const MATRIX = new Matrix4();
const TURN = new Quaternion();
const UPRIGHT = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3();
const COLOR = new Color();
const PAINT = new Color();
const TOP_TONE = new Color();
const BLOCK_TONE = new Color();

/** What the obby needs to know of the game to draw a frame. */
export interface ObbyView extends Reach {
  readonly course: Course;
  readonly state: GameState;
  readonly pal: Palette;
  readonly t: number;
  /** How much of a quick change to make in this frame, from 0 to 1. */
  readonly quick: number;
}

/** The platforms: studded tiles on top, plain blocks under them, checkpoints, red bars and the sign. */
export class Obby {
  readonly #owned = new Owned();
  readonly #heat = new Color("#ff5f8d");
  readonly #studs: RisingBlocks;
  readonly #blocks: RisingBlocks;
  readonly #poles: InstancedMesh;
  readonly #pads: InstancedMesh;
  readonly #marks: InstancedMesh;
  readonly #flags: InstancedMesh;
  readonly #bars: InstancedMesh;
  #checkpoints = 0;
  #barCount = 0;
  /** The colour a visitor asked for, and how much of it shows. */
  #paint = "";
  #painted = 0;
  #sign: Lettering | null = null;
  #signX = 0;

  constructor(scene: Scene, material: Material) {
    const owned = this.#owned;
    const rising = (name: "stud" | "block", max: number) => {
      const look = solid(
        { vertexColors: true, roughness: 0.5 },
        { heat: this.#heat, mist: [-3, -9] },
      );
      return owned.add(new RisingBlocks(prop(name), owned.add(look), max));
    };
    this.#studs = rising("stud", 160);
    this.#blocks = rising("block", 900);
    this.#poles = owned.add(instances(prop("pole"), material, MAX_CHECKPOINTS));
    this.#pads = owned.add(instances(prop("pad"), material, MAX_CHECKPOINTS));
    this.#marks = owned.add(instances(prop("padmark"), material, MAX_CHECKPOINTS, false));
    this.#flags = owned.add(instances(prop("pennant"), material, MAX_CHECKPOINTS));
    const red = owned.add(new MeshBasicMaterial({ color: "#ff2a2a" }));
    this.#bars = owned.add(instances(prop("cube"), red, MAX_BARS));
    scene.add(this.#studs.mesh, this.#blocks.mesh);
    scene.add(this.#poles, this.#pads, this.#marks, this.#flags, this.#bars);
  }

  /** Builds words out of blocks behind the platforms, starting at `x`. */
  setSign(text: string | null, x: number): void {
    this.#sign = text ? letters(text, 13) : null;
    this.#signX = x;
  }

  draw(view: ObbyView): void {
    const { course, state } = view;
    this.#heat.copy(view.pal.c.heat);
    this.#painted = lerp(this.#painted, state.bridge ? 1 : 0, view.quick);
    if (state.bridge) this.#paint = state.bridge;

    this.#studs.clear();
    this.#blocks.clear();
    this.#checkpoints = 0;
    this.#barCount = 0;
    const end = view.x + view.lead + 5;
    let platform = course.at(view.x - view.trailLen - 8);
    while (platform.a <= end) {
      this.#drawTiles(view, platform);
      if (platform.check) this.#drawCheckpoint(view, platform);
      if (platform.bar !== null) this.#drawBar(view, platform.bar, platform.h);
      platform = course.platform(platform.index + 1);
    }
    if (this.#sign) this.#drawSign(view, this.#sign);

    this.#studs.send();
    this.#blocks.send();
    sendInstances(this.#pads, this.#checkpoints);
    sendInstances(this.#marks, this.#checkpoints);
    sendInstances(this.#poles, this.#checkpoints);
    sendInstances(this.#flags, this.#checkpoints);
    sendInstances(this.#bars, this.#barCount);
  }

  dispose(): void {
    this.#owned.dispose();
  }

  #drawTiles(view: ObbyView, { index, a, b, h }: Platform): void {
    const tone = TONES[index % TONES.length];
    if (!tone) return;
    TOP_TONE.copy(tone);
    if (view.pal.name === "night") TOP_TONE.multiplyScalar(0.75);
    BLOCK_TONE.copy(TOP_TONE).multiplyScalar(0.62);
    for (let x = a + 1; x < b; x += 2) {
      const late = hash(x, 3) * 1.5;
      const top = this.#colorAt(TOP_TONE, x, 0);
      this.#studs.put(view, x, h - 0.5, 1, STUD_SIZE, top, late);
      this.#studs.put(view, x, h - 0.5, -1, STUD_SIZE, top, late + 0.6);
      if (x <= a + 1.5 || x >= b - 1.5) continue;
      const under = this.#colorAt(BLOCK_TONE, x, 0.12);
      this.#blocks.put(view, x, h - 1.45, 0, BLOCK_SIZE, under, late + 1);
    }
  }

  /** The tone of a platform under the paint a visitor asked for, `dim` darker. */
  #colorAt(tone: Color, x: number, dim: number): Color {
    COLOR.copy(tone);
    if (this.#painted <= 0.01) return COLOR;
    if (this.#paint === "rainbow") {
      PAINT.setHSL((((x * 0.035) % 1) + 1) % 1, 0.8, 0.68 - dim);
    } else {
      PAINT.set(this.#paint).offsetHSL(0, 0, -dim);
    }
    return COLOR.lerp(PAINT, this.#painted * 0.94);
  }

  #drawCheckpoint(view: ObbyView, platform: Platform): void {
    if (this.#checkpoints >= MAX_CHECKPOINTS) return;
    const x = platform.a + 5;
    const arrived = arrival(view, x, 2);
    const sunk = sinking(view, x);
    const goal = view.x > x - 0.5 ? 1 : 0;
    const raised = lerp(platform.raised ?? goal, goal, view.quick);
    platform.raised = raised;
    if (arrived <= 0 || sunk >= 1) return;

    const slot = this.#checkpoints++;
    const size = backOut(arrived) * (1 - sunk);
    const y = platform.h + 0.14 - sunk * sunk * 9;
    SCALE.setScalar(Math.max(0.001, size));

    MATRIX.compose(PLACE.set(x, y, 0), UPRIGHT, SCALE);
    this.#pads.setMatrixAt(slot, MATRIX);
    this.#marks.setMatrixAt(slot, MATRIX);
    this.#pads.setColorAt(slot, COLOR.copy(PAD_OFF).lerp(PAD_ON, raised * 0.95));
    this.#marks.setColorAt(slot, COLOR.copy(MARK_OFF).lerp(MARK_ON, raised));

    this.#poles.setMatrixAt(slot, MATRIX.compose(PLACE.set(x, y - 0.14, -1.55), UPRIGHT, SCALE));
    TURN.setFromEuler(ANGLES.set(0, 0.18 * Math.sin(view.t * 2.4 + x), 0));
    PLACE.set(x, y + (1.1 + 1.6 * raised) * size, -1.55);
    this.#flags.setMatrixAt(slot, MATRIX.compose(PLACE, TURN, SCALE));
    this.#flags.setColorAt(slot, COLOR.copy(FLAG_OFF).lerp(FLAG_ON, raised));
  }

  #drawBar(view: ObbyView, x: number, floor: number): void {
    if (this.#barCount >= MAX_BARS) return;
    const arrived = arrival(view, x, 2);
    const sunk = sinking(view, x);
    if (arrived <= 0 || sunk >= 1) return;
    PLACE.set(x, floor + 0.42 - sunk * sunk * 9, 0);
    SCALE.set(0.55 * arrived, 0.55 * arrived, 3.7 * arrived);
    this.#bars.setMatrixAt(this.#barCount++, MATRIX.compose(PLACE, UPRIGHT, SCALE));
  }

  #drawSign(view: ObbyView, sign: Lettering): void {
    const size = clamp(22 / sign.w, 0.3, 0.6);
    // Once the runner has passed it, it comes back ahead.
    if (this.#signX + sign.w * size < view.x - view.trailLen - 12)
      this.#signX = view.x + view.lead + 4;
    SIGN_SIZE.set(size, size, size * 2.2);
    for (const cell of sign.cells) {
      const x = this.#signX + cell.x * size;
      COLOR.copy(SIGN_BOTTOM).lerp(SIGN_TOP, cell.y / sign.h);
      const late = hash(cell.x, cell.y, 3) * 1.5;
      this.#blocks.put(view, x, 4.6 + cell.y * size, -5.5, SIGN_SIZE, COLOR, late);
    }
  }
}
