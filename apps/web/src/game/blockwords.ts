import {
  Color,
  Euler,
  type InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";

import { addHeat, sendInstances } from "./instances.ts";
import { clamp, hash, lerp } from "./kit.ts";
import { letters } from "./letters.ts";
import { prop } from "./props.ts";
import { solid } from "./solid.ts";

const LETTER_SIZE = 26;
const LINE_GAP = 3;
const DEPTH = 4.2;
const GRAVITY = 62;

const DAY_TONES = { bottom: new Color("#5a2fd0"), top: new Color("#b08cff") };
const NIGHT_TONES = { bottom: new Color("#7c4ff2"), top: new Color("#efe6ff") };

const MATRIX = new Matrix4();
const TURN = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3(1, 1, DEPTH);
const COLOR = new Color();

interface Block {
  /** Its place in the letters. */
  homeX: number;
  homeY: number;
  /** A number of its own, from 0 to 1. */
  luck: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  turning: number;
  heat: number;
  /** Seconds before it goes home. */
  free: number;
  /** It hangs in the air until it goes home, instead of falling. */
  held: boolean;
}

/** Words made of blocks, one line above the other. They can be forged and smashed. */
export class BlockWords {
  readonly mesh: InstancedMesh;
  readonly width: number;
  /** The top of the first line. */
  readonly top: number;
  /** Where the runner sits: near the right end of the first line. */
  readonly seatX: number;
  readonly #blocks: Block[] = [];
  readonly #material: Material;
  readonly #heat: InstancedBufferAttribute;
  readonly #heatColor = new Color();

  constructor(lines: readonly string[]) {
    let bottom = 0;
    let width = 0;
    let top = 0;
    let firstWidth = 0;
    for (const line of lines.toReversed()) {
      const lettering = letters(line, LETTER_SIZE);
      for (const { x, y } of lettering.cells) {
        this.#addBlock(x - lettering.w / 2, y + bottom + 0.5);
      }
      width = Math.max(width, lettering.w);
      firstWidth = lettering.w;
      top = bottom + lettering.h;
      bottom = top + LINE_GAP;
    }
    this.width = width;
    this.top = top;
    this.seatX = firstWidth / 2 - 6;

    const geometry = prop("block").clone();
    this.#heat = addHeat(geometry, this.#blocks.length);
    this.#material = solid({ vertexColors: true }, { heat: this.#heatColor, mist: [-1, -9] });
    this.mesh = new InstancedMesh(geometry, this.#material, this.#blocks.length);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Heats the letters and drops them in from above. */
  forge(): void {
    for (const block of this.#blocks) {
      const { homeX, homeY, luck } = block;
      block.free = 0.25 + (homeX / this.width + 0.5) * 0.9 + luck * 0.25;
      block.x = homeX + (luck - 0.5) * 26;
      block.y = homeY + 46 + luck * 24;
      block.z = (hash(luck * 99) - 0.5) * 30;
      block.vx = 0;
      block.vy = 0;
      block.vz = 0;
      block.heat = 1;
      block.angle = luck * 6;
      block.held = true;
    }
  }

  /** Knocks away the blocks round a place. */
  smash(x: number, y: number, power: number): void {
    const reach = 13 * power;
    for (const block of this.#blocks) {
      const dx = block.x - x;
      const dy = block.y - y;
      const distance = Math.hypot(dx, dy);
      if (distance > reach) continue;
      const { luck } = block;
      const closeness = 1 - distance / reach;
      const force = closeness * 46 * power;
      block.vx += (dx / (distance + 1)) * force + (luck - 0.5) * 10;
      block.vy += (dy / (distance + 1)) * force + 14;
      block.vz += (8 + luck * 34) * closeness;
      block.turning = (luck - 0.5) * 16;
      block.free = 0.9 + luck * 0.7;
      block.heat = 1;
      block.held = false;
    }
  }

  /** Moves the blocks, and returns the height of the one under the seat. */
  step(dt: number, heat: Color, night: boolean): number {
    this.#heatColor.copy(heat);
    const tones = night ? NIGHT_TONES : DAY_TONES;
    const homing = 1 - Math.exp(-dt * 9);
    const cooling = Math.exp(-dt * 1.3);
    let highest = 0;
    let seat = 0;
    let i = 0;
    for (const block of this.#blocks) {
      block.free -= dt;
      if (block.free <= 0) this.#goHome(block, homing, cooling);
      else if (!block.held) this.#tumble(block, dt);
      if (Math.abs(block.homeX - this.seatX) < 2 && block.homeY > highest) {
        highest = block.homeY;
        seat = block.y;
      }

      TURN.setFromEuler(ANGLES.set(block.angle, block.angle * 0.7, 0));
      MATRIX.compose(PLACE.set(block.x, block.y, block.z), TURN, SCALE);
      this.mesh.setMatrixAt(i, MATRIX);
      const light = clamp(block.homeY / this.top) ** 1.2 * 0.9 + (block.luck - 0.5) * 0.12;
      this.mesh.setColorAt(i, COLOR.copy(tones.bottom).lerp(tones.top, light));
      this.#heat.setX(i, block.heat);
      i++;
    }
    sendInstances(this.mesh);
    this.#heat.needsUpdate = true;
    return seat;
  }

  dispose(): void {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.#material.dispose();
  }

  #addBlock(homeX: number, homeY: number): void {
    this.#blocks.push({
      homeX,
      homeY,
      luck: hash(this.#blocks.length, 1),
      x: homeX,
      y: homeY,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      angle: 0,
      turning: 0,
      heat: 0,
      free: 0,
      held: false,
    });
  }

  #goHome(block: Block, homing: number, cooling: number): void {
    block.held = false;
    block.x = lerp(block.x, block.homeX, homing);
    block.y = lerp(block.y, block.homeY, homing);
    block.z = lerp(block.z, 0, homing);
    block.angle = lerp(block.angle, 0, homing);
    block.vx = 0;
    block.vy = 0;
    block.vz = 0;
    block.heat *= cooling;
  }

  #tumble(block: Block, dt: number): void {
    block.vy -= GRAVITY * dt;
    block.x += block.vx * dt;
    block.y += block.vy * dt;
    block.z += block.vz * dt;
    block.angle += block.turning * dt;
    if (block.y >= 0.5) return;
    block.y = 0.5;
    block.vy = Math.abs(block.vy) * 0.35;
    block.vx *= 0.7;
    block.vz *= 0.7;
  }
}
