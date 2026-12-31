import { Group, type Material, Mesh } from "three";

import { prop } from "./props.ts";

const WHEEL_RADIUS = 0.44;

/** The front and back wheels of a kart, each pair on its axle. */
export function axles(material: Material): Mesh[] {
  return [1.05, -0.95].map((z) => {
    const axle = new Mesh(prop("wheel"), material);
    axle.position.set(0, WHEEL_RADIUS, z);
    axle.castShadow = true;
    return axle;
  });
}

export class Kart {
  readonly root = new Group();
  readonly #axles: Mesh[];

  constructor(material: Material) {
    const body = new Mesh(prop("kart"), material);
    body.castShadow = true;
    this.#axles = axles(material);
    this.root.add(body, ...this.#axles);
    this.root.rotation.order = "ZYX";
  }

  /** Turns the wheels as far as they rolled. */
  roll(distance: number): void {
    for (const axle of this.#axles) axle.rotation.x = distance / WHEEL_RADIUS;
  }
}
