// Every model of the game. They are made in Blender with Rofoundry's own art tools.
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  ImageBitmapLoader,
  type InterleavedBufferAttribute,
  type Interpolant,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PMREMGenerator,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  type SkinnedMesh,
  SphereGeometry,
  Texture,
  type WebGLRenderer,
} from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import avatar0 from "./images/avatar0.webp?url";
import avatar1 from "./images/avatar1.webp?url";
import avatar2 from "./images/avatar2.webp?url";
import avatar3 from "./images/avatar3.webp?url";
import dragonUrl from "./models/dragon.glb?url";
import hero0 from "./models/hero0.glb?url";
import hero1 from "./models/hero1.glb?url";
import hero2 from "./models/hero2.glb?url";
import hero3 from "./models/hero3.glb?url";
import movesUrl from "./models/moves.glb?url";
import propsUrl from "./models/props.glb?url";
import { Owned } from "./owned.ts";

export type PropName =
  | "anvil"
  | "block"
  | "cloud"
  | "coin"
  | "crown"
  | "crystal"
  | "cube"
  | "donut"
  | "duck"
  | "flake"
  | "hammer"
  | "heart"
  | "kart"
  | "pad"
  | "padmark"
  | "pennant"
  | "pine"
  | "pizza"
  | "pole"
  | "spark1"
  | "spark2"
  | "star"
  | "stud"
  | "wheel";

export type MoveName = "run" | "jump" | "idle" | "sit" | "drive" | "wave" | "dance" | "strike";

interface Track {
  bone: string;
  what: "position" | "quaternion";
  at: Interpolant;
}

export interface Move {
  length: number;
  tracks: Track[];
  /** The bones that this move turns, and those it carries around. */
  turns: Set<string>;
  carries: Set<string>;
}

/** An avatar is a standard block body wearing a painted sheet, with our own hair and accessories on top. */
interface Avatar {
  body: Object3D;
  sheet: Texture;
}

interface DragonRig {
  geometry: BufferGeometry;
  inverses: Matrix4[];
  bones: { name: string; rest: Matrix4 }[];
}

/** What `loadRest` has brought in so far. */
export const ready: { friends: boolean; dragon: DragonRig | null } = {
  friends: false,
  dragon: null,
};

const geometries = new Map<string, BufferGeometry>();
const moves = new Map<string, Move>();
const avatars = new Map<number, Avatar>();
const AVATAR_FILES = [
  { model: hero0, sheet: avatar0 },
  { model: hero1, sheet: avatar1 },
  { model: hero2, sheet: avatar2 },
  { model: hero3, sheet: avatar3 },
];

function loaded<K, V>(from: Map<K, V>, key: K): V {
  const value = from.get(key);
  if (!value) throw new Error(`The model "${String(key)}" is not loaded`);
  return value;
}

/** The shared geometry of a model. Clone it before changing it, and do not dispose it. */
export const prop = (name: PropName): BufferGeometry => loaded(geometries, name);
export const move = (name: MoveName): Move => loaded(moves, name);
export const avatar = (index: number): Avatar => loaded(avatars, index);

export function isMesh(object: Object3D): object is Mesh {
  return "isMesh" in object;
}

export function isSkinnedMesh(object: Object3D): object is SkinnedMesh {
  return "isSkinnedMesh" in object;
}

type VertexData = BufferAttribute | InterleavedBufferAttribute;

function toFloats(data: VertexData, change = (value: number) => value): BufferAttribute {
  const floats = new Float32Array(data.count * 3);
  for (let i = 0; i < data.count; i++) {
    floats[i * 3] = change(data.getX(i));
    floats[i * 3 + 1] = change(data.getY(i));
    floats[i * 3 + 2] = change(data.getZ(i));
  }
  return new BufferAttribute(floats, 3);
}

/** Files store the square root of each colour, so dark tones keep their detail in 8 bits. */
function restoreColors(geometry: BufferGeometry): void {
  const color = geometry.getAttribute("color");
  geometry.setAttribute(
    "color",
    toFloats(color, (value) => value * value),
  );
}

/** Plain geometry in page units: models face -Z in the file and +Z here. */
function plainGeometry(mesh: Mesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setIndex(mesh.geometry.index);
  geometry.setAttribute("position", toFloats(mesh.geometry.getAttribute("position")));
  geometry.setAttribute("normal", toFloats(mesh.geometry.getAttribute("normal")));
  geometry.setAttribute("color", mesh.geometry.getAttribute("color"));
  restoreColors(geometry);
  mesh.updateWorldMatrix(true, false);
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.rotateY(Math.PI);
  return geometry;
}

const CLOUD_SHADE = [0.72, 0.6, 0.97] as const;

/** Clouds are unlit, so their shading is a lilac tint in the vertex colours. */
function tintCloud(geometry: BufferGeometry): void {
  const color = geometry.getAttribute("color");
  const [r, g, b] = CLOUD_SHADE;
  const tint = (shade: number, value: number) =>
    shade + (1 - shade) * Math.min(1, value * 1.12) ** 1.5;
  for (let i = 0; i < color.count; i++) {
    color.setXYZ(i, tint(r, color.getX(i)), tint(g, color.getY(i)), tint(b, color.getZ(i)));
  }
}

let gltfLoader: Promise<GLTFLoader> | null = null;

/** The decoder compiles WebAssembly on import, which a Worker forbids, so only a page imports it. */
async function createLoader(): Promise<GLTFLoader> {
  const { MeshoptDecoder } = await import("three/examples/jsm/libs/meshopt_decoder.module.js");
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

async function read(url: string): Promise<GLTF> {
  gltfLoader ??= createLoader().catch((error: unknown) => {
    gltfLoader = null;
    throw error;
  });
  const loader = await gltfLoader;
  return loader.loadAsync(url);
}

async function readSheet(url: string): Promise<Texture> {
  // An image bitmap is decoded off the main thread.
  const loader = new ImageBitmapLoader().setOptions({
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const sheet = new Texture(await loader.loadAsync(url));
  sheet.flipY = false;
  sheet.colorSpace = SRGBColorSpace;
  sheet.anisotropy = 8;
  sheet.needsUpdate = true;
  return sheet;
}

async function loadAvatar(index: number): Promise<void> {
  const files = AVATAR_FILES[index];
  if (!files || avatars.has(index)) return;
  const [{ scene }, sheet] = await Promise.all([read(files.model), readSheet(files.sheet)]);
  scene.traverse((object) => {
    if (isMesh(object) && object.geometry.hasAttribute("color")) restoreColors(object.geometry);
  });
  avatars.set(index, { body: scene, sheet });
}

function readMoves(gltf: GLTF): void {
  for (const clip of gltf.animations) {
    const found: Move = {
      length: clip.duration,
      tracks: [],
      turns: new Set(),
      carries: new Set(),
    };
    for (const track of clip.tracks) {
      const [node = "", what] = track.name.split(".");
      if (what !== "position" && what !== "quaternion") continue;
      // Every clip has its own skeleton in the file, so the names of the bones carry a number.
      const bone = node.replace(/_\d+$/, "");
      found.tracks.push({ bone, what, at: track.InterpolantFactoryMethodLinear() });
      (what === "position" ? found.carries : found.turns).add(bone);
    }
    moves.set(clip.name, found);
  }
}

async function loadFirst(): Promise<void> {
  const [set, clips] = await Promise.all([read(propsUrl), read(movesUrl), loadAvatar(0)]);
  set.scene.traverse((object) => {
    if (isMesh(object)) geometries.set(object.name.replace(/Mesh$/, ""), plainGeometry(object));
  });
  prop("padmark").rotateY(Math.PI);
  tintCloud(prop("cloud"));
  readMoves(clips);
}

/** Waits until the browser has a moment to spare. */
export function rest(): Promise<void> {
  return new Promise((resolve) => {
    // Safari has no requestIdleCallback.
    if ("requestIdleCallback" in globalThis) requestIdleCallback(() => resolve(), { timeout: 200 });
    else setTimeout(resolve, 40);
  });
}

async function loadOthers(): Promise<void> {
  // One at a time, with room to breathe between, so the game never stops for it.
  for (const index of [1, 2, 3]) {
    // eslint-disable-next-line no-await-in-loop -- Decoding them together would stall a frame.
    await loadAvatar(index);
    // eslint-disable-next-line no-await-in-loop -- Same reason.
    await rest();
  }
  ready.friends = true;

  const { scene } = await read(dragonUrl);
  await rest();
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!isSkinnedMesh(object)) return;
    restoreColors(object.geometry);
    ready.dragon = {
      geometry: object.geometry,
      inverses: object.skeleton.boneInverses,
      bones: object.skeleton.bones.map((bone) => ({
        name: bone.name,
        rest: bone.matrixWorld.clone(),
      })),
    };
  });
}

let first: Promise<void> | null = null;
let others: Promise<void> | null = null;

/** Loads what the first picture needs. Later calls return the same promise, unless it failed. */
export function load(): Promise<void> {
  first ??= loadFirst().catch((error: unknown) => {
    first = null;
    throw error;
  });
  return first;
}

/** Loads what can follow: the friends, then the dragon. Same caching as `load`. */
export function loadRest(): Promise<void> {
  others ??= loadOthers().catch((error: unknown) => {
    others = null;
    throw error;
  });
  return others;
}

const DOME_VERTEX = `
varying vec3 p;
void main() {
  p = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const DOME_FRAGMENT = `
varying vec3 p;
void main() {
  vec3 c = mix(vec3(0.62, 0.42, 0.95), vec3(0.93, 0.88, 1.0), smoothstep(-0.05, 0.7, p.y));
  c = mix(c, vec3(0.75, 0.28, 0.6), smoothstep(0.0, -0.8, p.y));
  gl_FragColor = vec4(c, 1.0);
}`;

const LAMPS = [
  { x: 7, y: 11, z: 8, w: 9, h: 6, brightness: 7 },
  { x: -11, y: 5, z: 3, w: 3, h: 9, brightness: 4 },
  { x: 3, y: 6, z: -12, w: 10, h: 3, brightness: 3 },
];

/** The light that scenes built from now on get from all round. Filled by `makeEnv`. */
export const env: { map: Texture | null } = { map: null };
const envTargets = new WeakMap<WebGLRenderer, { dispose(): void }>();

/**
 * Makes the soft lilac light from all round, so rounded edges catch something. The map only works in
 * the renderer that made it, so every new renderer needs its own call before its scenes are built.
 */
export function makeEnv(renderer: WebGLRenderer): void {
  const owned = new Owned();
  const scene = new Scene();
  const domeMaterial = new ShaderMaterial({
    side: BackSide,
    vertexShader: DOME_VERTEX,
    fragmentShader: DOME_FRAGMENT,
  });
  scene.add(new Mesh(owned.add(new SphereGeometry(20, 32, 24)), owned.add(domeMaterial)));
  for (const { x, y, z, w, h, brightness } of LAMPS) {
    const color = new Color(brightness, brightness, brightness);
    const material = owned.add(new MeshBasicMaterial({ color }));
    const lamp = new Mesh(owned.add(new PlaneGeometry(w, h)), material);
    lamp.position.set(x, y, z);
    lamp.lookAt(0, 0, 0);
    scene.add(lamp);
  }

  const generator = owned.add(new PMREMGenerator(renderer));
  const target = generator.fromScene(scene, 0.03);
  owned.dispose();
  envTargets.get(renderer)?.dispose();
  envTargets.set(renderer, target);
  env.map = target.texture;
}
