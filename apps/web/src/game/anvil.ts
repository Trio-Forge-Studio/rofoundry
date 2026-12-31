import {
  Color,
  Euler,
  InstancedMesh,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  Quaternion,
  type Scene,
  Vector3,
} from "three";

import { sendInstances } from "./instances.ts";
import { type PaletteColors, TAU, hash } from "./kit.ts";
import { Owned } from "./owned.ts";
import { prop } from "./props.ts";
import { solid } from "./solid.ts";

const SIZE = 0.2;
const STONES = 16;
/** The height of its face, where the runner stands. */
export const ANVIL_TOP = 13.84;

const LILAC = new Color("#7651d3");
const COLOR = new Color();
const MATRIX = new Matrix4();
const TURN = new Quaternion();
const ANGLES = new Euler();
const PLACE = new Vector3();
const SCALE = new Vector3();

/** The great anvil from the sky, close by: the last checkpoint stands on it. */
export class Anvil {
  readonly #owned = new Owned();
  readonly #material: MeshStandardMaterial;
  readonly #sparks: Mesh[];
  readonly #flag: Mesh;
  readonly #stones: InstancedMesh;

  constructor(scene: Scene) {
    const owned = this.#owned;
    this.#material = owned.add(solid({ vertexColors: true, roughness: 0.4 }, { mist: [3, -4] }));
    const body = new Mesh(prop("anvil"), this.#material);
    body.scale.setScalar(SIZE);
    body.castShadow = true;
    body.receiveShadow = true;

    const glow = solid({
      vertexColors: true,
      color: "#ff6186",
      emissive: "#ff3f78",
      emissiveIntensity: 0.55,
    });
    owned.add(glow);
    this.#sparks = [new Mesh(prop("spark1"), glow), new Mesh(prop("spark2"), glow)];
    for (const spark of this.#sparks) spark.scale.setScalar(SIZE);

    const pole = new Mesh(prop("pole"), owned.add(solid({ vertexColors: true })));
    const cloth = owned.add(solid({ vertexColors: true, color: "#ff5a83" }));
    this.#flag = new Mesh(prop("pennant"), cloth);
    for (const part of [pole, this.#flag]) {
      part.castShadow = true;
      part.scale.setScalar(1.5);
    }
    pole.position.set(7.2, ANVIL_TOP, -1.4);
    this.#flag.position.set(7.2, 18, -1.4);

    // Loose blocks of the bridge, half sunk around it.
    const stone = owned.add(solid({ vertexColors: true }, { mist: [0.6, -3] }));
    this.#stones = owned.add(new InstancedMesh(prop("block"), stone, STONES));
    this.#stones.castShadow = true;
    this.#stones.receiveShadow = true;
    this.#stones.frustumCulled = false;
    scene.add(body, ...this.#sparks, pole, this.#flag, this.#stones);
  }

  /** `hop` is how high the sparks jump off the anvil, from 0 to 1. */
  paint(colors: PaletteColors, time: number, hop: number): void {
    this.#material.color.copy(colors.stoneA).lerp(LILAC, 0.45);
    this.#flag.rotation.y = Math.PI + 0.2 * Math.sin(time * 2);
    let i = 0;
    for (const spark of this.#sparks) {
      const bob = 0.12 * Math.sin(time * 1.6 + i);
      spark.position.set(-hop * (2.2 - i * 1.3), hop * 3.2 + bob, 0);
      i++;
    }
    for (let stone = 0; stone < STONES; stone++) this.#floatStone(stone, colors, time);
    sendInstances(this.#stones);
  }

  dispose(): void {
    this.#owned.dispose();
  }

  #floatStone(i: number, colors: PaletteColors, time: number): void {
    const angle = hash(i, 3) * TAU;
    const distance = 11 + hash(i, 4) * 30;
    const size = 0.8 + hash(i, 5) * 1.6;
    TURN.setFromEuler(
      ANGLES.set(hash(i, 6), hash(i, 7) * 3, hash(i, 8) + 0.05 * Math.sin(time + i)),
    );
    PLACE.set(
      Math.cos(angle) * distance * 1.3,
      -1.2 + hash(i, 9) * 1.3 + 0.12 * Math.sin(time * 0.8 + i),
      Math.sin(angle) * distance * 0.7 - 6,
    );
    SCALE.set(size, size, size * 1.7);
    this.#stones.setMatrixAt(i, MATRIX.compose(PLACE, TURN, SCALE));
    this.#stones.setColorAt(i, COLOR.copy(colors.stoneA).lerp(colors.cap, hash(i, 2)));
  }
}
