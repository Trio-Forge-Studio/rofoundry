import {
  type BufferGeometry,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";

import { type Reach, arrival, sinking } from "./course.ts";
import { lerp, smooth } from "./kit.ts";

const MATRIX = new Matrix4();
const PLACE = new Vector3();
const SCALE = new Vector3();
const UPRIGHT = new Quaternion();
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/** Many copies of a model that move every frame. All of them start hidden. */
export function instances(
  geometry: BufferGeometry,
  material: Material,
  max: number,
  shadow = true,
): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, max);
  mesh.frustumCulled = false;
  mesh.castShadow = shadow;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  for (let i = 0; i < max; i++) mesh.setMatrixAt(i, HIDDEN);
  return mesh;
}

/** Hides the copies from `from` on. */
export function hideFrom(mesh: InstancedMesh, from: number): void {
  for (let i = from; i < mesh.instanceMatrix.count; i++) mesh.setMatrixAt(i, HIDDEN);
}

/** Sends the changed copies to the graphics card. Only the first `count` are drawn. */
export function sendInstances(mesh: InstancedMesh, count = mesh.count): void {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** Gives a geometry of its own one `aHeat` value per copy, which `solid` turns into a glow. */
export function addHeat(geometry: BufferGeometry, count: number): InstancedBufferAttribute {
  const heat = new InstancedBufferAttribute(new Float32Array(count), 1);
  heat.setUsage(DynamicDrawUsage);
  geometry.setAttribute("aHeat", heat);
  return heat;
}

/** Blocks that rise hot out of the sea ahead of the runner, and sink again behind. */
export class RisingBlocks {
  readonly mesh: InstancedMesh;
  readonly #heat: InstancedBufferAttribute;
  readonly #max: number;
  #count = 0;

  constructor(geometry: BufferGeometry, material: Material, max: number) {
    const own = geometry.clone();
    this.#max = max;
    this.#heat = addHeat(own, max);
    this.mesh = new InstancedMesh(own, material, max);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, new Color());
    this.mesh.instanceColor?.setUsage(DynamicDrawUsage);
  }

  /** Starts a new frame. */
  clear(): void {
    this.#count = 0;
  }

  put(
    reach: Reach,
    x: number,
    y: number,
    z: number,
    size: { readonly x: number; readonly y: number; readonly z: number },
    color: Color,
    late: number,
  ): void {
    const arrived = arrival(reach, x, late);
    const sunk = sinking(reach, x);
    if (arrived <= 0 || sunk >= 1 || this.#count >= this.#max) return;
    const rise = 1 - (1 - arrived) ** 3;
    const grown = lerp(0.7, 1, rise) * (1 - sunk * sunk * 0.4);
    PLACE.set(x, y - (1 - rise) * 7 - sunk * sunk * 9, z);
    SCALE.set(size.x * grown, size.y * grown, size.z * grown);
    this.mesh.setMatrixAt(this.#count, MATRIX.compose(PLACE, UPRIGHT, SCALE));
    this.mesh.setColorAt(this.#count, color);
    this.#heat.setX(this.#count, 0.6 * (1 - smooth(0.35, 1, arrived)));
    this.#count++;
  }

  /** Ends the frame. */
  send(): void {
    sendInstances(this.mesh, this.#count);
    this.#heat.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
  }
}
