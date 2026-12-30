import {
  Bone,
  Line,
  LoadingManager,
  Mesh,
  Points,
  PropertyBinding,
  SkinnedMesh,
  Texture,
  type Object3D,
} from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";

export async function loadGlb(bytes: ArrayBuffer, manager = new LoadingManager()) {
  const blobUrls = new Set<string>();
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:")) {
      blobUrls.add(url);
      return url;
    }
    if (url.startsWith("data:")) return url;
    throw new Error("GLB references an external resource");
  });
  try {
    if (new DataView(bytes).getUint32(0, true) !== 0x46546c67)
      throw new Error("Expected a binary glTF file");
    return await new GLTFLoader(manager).parseAsync(bytes, "");
  } finally {
    for (const url of blobUrls) URL.revokeObjectURL(url);
  }
}

/** The loader renames nodes that share a name. The original name is what two files have in common. */
const nameOf = (node: Object3D): unknown => node.userData.name ?? node.name;

/** Points the clips of one file at the bones of another file with the same skeleton. */
export function retarget(
  { scene, animations }: Pick<GLTF, "scene" | "animations">,
  model: Object3D,
) {
  const nodes = new Map<unknown, Object3D>();
  model.traverse((node) => {
    if (node instanceof Mesh) return;
    if (node instanceof Bone || !nodes.has(nameOf(node))) nodes.set(nameOf(node), node);
  });
  return animations.map((animation) => {
    const clip = animation.clone();
    clip.tracks = clip.tracks.flatMap((track) => {
      const { nodeName, propertyName } = PropertyBinding.parseTrackName(track.name);
      const source = scene.getObjectByName(nodeName);
      const target = source && nodes.get(nameOf(source));
      if (!target) return [];
      track.name = `${target.uuid}.${propertyName}`;
      return [track];
    });
    if (!clip.tracks.length) throw new Error("The clip moves no bone of this model");
    return clip;
  });
}

/** A GLB in base64, or a model with another GLB whose clip it plays. */
export type PreviewData = string | { model: string; motion: string };
export async function openPreview(data: PreviewData) {
  const open = (glb: string) => loadGlb(Uint8Array.fromBase64(glb).buffer);
  if (typeof data === "string") return open(data);
  const gltf = await open(data.model);
  try {
    const motion = await open(data.motion);
    try {
      gltf.animations = retarget(motion, gltf.scene);
    } finally {
      disposeGlb(motion.scenes);
    }
  } catch (error) {
    disposeGlb(gltf.scenes);
    throw error;
  }
  return gltf;
}

export function disposeGlb(scenes: readonly Object3D[]) {
  const resources = new Set<{ dispose(): void }>();
  const images = new Set<ImageBitmap>();
  for (const scene of scenes)
    scene.traverse((node) => {
      if (node instanceof SkinnedMesh) resources.add(node.skeleton);
      if (!(node instanceof Mesh || node instanceof Line || node instanceof Points)) return;
      resources.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        resources.add(material);
        for (const value of Object.values(material)) {
          if (!(value instanceof Texture)) continue;
          resources.add(value);
          if (typeof ImageBitmap !== "undefined" && value.image instanceof ImageBitmap)
            images.add(value.image);
        }
      }
    });
  for (const resource of resources) resource.dispose();
  for (const image of images) image.close();
}
