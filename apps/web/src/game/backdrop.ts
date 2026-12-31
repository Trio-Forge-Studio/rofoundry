import {
  Group,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type PerspectiveCamera,
  type Scene,
  Vector3,
} from "three";

import { type Palette, type PaletteColors, clamp, hash, lerp } from "./kit.ts";
import { Owned } from "./owned.ts";
import { prop } from "./props.ts";
import { Sky } from "./sky.ts";
import { solid } from "./solid.ts";

const CLOUDS = 6;
/** The stretch of sky that the clouds drift across before they come round again. */
const CLOUD_LOOP = 560;
const TITAN_DISTANCE = 235;
const TITAN_SCALE = 0.42;

const PLACE = new Vector3();

export interface BackdropShot {
  yaw: number;
  aspect: number;
  /** Where the great anvil stands in the frame, from -1 to 1. */
  titan: readonly [number, number];
  sunR: number;
}

/** One landmark, the sun, a few clouds. Nothing else competes with the obby. */
export class Backdrop {
  readonly #owned = new Owned();
  readonly #sky = this.#owned.add(new Sky());
  readonly #titan = new Group();
  readonly #titanMaterial: MeshStandardMaterial;
  readonly #sparkMaterial = this.#owned.add(new MeshBasicMaterial({ fog: false }));
  readonly #cloudMaterial: MeshBasicMaterial;
  readonly #clouds: Mesh[] = [];

  constructor(scene: Scene) {
    this.#titanMaterial = this.#owned.add(
      solid({ vertexColors: true, fog: false, roughness: 0.7 }),
    );
    this.#titan.add(
      new Mesh(prop("anvil"), this.#titanMaterial),
      new Mesh(prop("spark1"), this.#sparkMaterial),
      new Mesh(prop("spark2"), this.#sparkMaterial),
    );
    this.#titan.scale.setScalar(TITAN_SCALE);
    this.#cloudMaterial = this.#owned.add(
      new MeshBasicMaterial({ fog: false, vertexColors: true }),
    );
    for (let i = 0; i < CLOUDS; i++)
      this.#clouds.push(new Mesh(prop("cloud"), this.#cloudMaterial));
    scene.add(this.#sky.mesh, this.#titan, ...this.#clouds);
  }

  /** `amount` is how much of a slow change to make in this frame, from 0 to 1. */
  paint(palette: Palette, time: number, x: number, lead: number, amount: number): void {
    const { c: colors, name } = palette;
    const night = name === "night";
    this.#sky.paint(colors, time);
    const { uStars } = this.#sky.uniforms;
    uStars.value = lerp(uStars.value, night ? 0.6 : 0, amount);

    if (night) this.#cloudMaterial.color.copy(colors.fog);
    else this.#cloudMaterial.color.copy(colors.top).lerp(colors.sun, 0.45);
    let i = 0;
    for (const cloud of this.#clouds) {
      const start = (i + hash(i, 1) * 0.6) * (CLOUD_LOOP / CLOUDS) - time * 1.2;
      const along = (((start - x * 0.3) % CLOUD_LOOP) + CLOUD_LOOP) % CLOUD_LOOP;
      const size = 2.2 + hash(i, 4);
      cloud.scale.set(i % 2 ? -size : size, size, size);
      cloud.position.set(x + along - CLOUD_LOOP / 2 + lead * 6, 44 + hash(i, 2) * 40, -340 - i * 9);
      i++;
    }
  }

  /** The great anvil keeps its place in the frame, with the sun behind its face. */
  frame(camera: PerspectiveCamera, shot: BackdropShot, colors: PaletteColors): void {
    const { yaw, aspect, titan, sunR } = shot;
    // On a narrow screen it stands behind the headline, so it fades into the sky there.
    const veil = aspect < 0.9 ? 0.6 : 0;
    this.#titanMaterial.color.copy(colors.titan).lerp(colors.fog, veil);
    this.#titanMaterial.emissive.copy(colors.fog).multiplyScalar(veil * 0.5);
    this.#sparkMaterial.color
      .copy(colors.heat)
      .lerp(colors.sun, 0.3)
      .lerp(colors.fog, veil * 0.9);

    const u = this.#sky.uniforms;
    PLACE.set(titan[0], titan[1], 0.5).unproject(camera).sub(camera.position);
    PLACE.normalize().multiplyScalar(TITAN_DISTANCE).add(camera.position);
    this.#titan.position.copy(PLACE);
    this.#titan.rotation.y = -yaw - 0.2;
    PLACE.y += 40;
    PLACE.project(camera);
    u.uSunAt.value.set(PLACE.x * 0.5 + 0.5, PLACE.y * 0.5 + 0.5);
    u.uAspect.value = aspect;
    u.uSunRadius.value = sunR;

    PLACE.set(camera.position.x + 600 * Math.sin(yaw), -6, -600 * Math.cos(yaw)).project(camera);
    u.uHorizonY.value = clamp(PLACE.y * 0.5 + 0.5, 0, 0.8);
  }

  dispose(): void {
    this.#owned.dispose();
  }
}
