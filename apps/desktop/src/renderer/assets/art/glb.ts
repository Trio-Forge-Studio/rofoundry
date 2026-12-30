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
import { nameOf } from "./parts.ts";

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

/** Points the clips of one file at the bones of another file with the same skeleton. */
export function retarget(
  { scene, animations }: Pick<GLTF, "scene" | "animations">,
  model: Object3D,
) {
  const nodes = new Map<string, Object3D>();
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

export const openGlb = (base64: string) => loadGlb(Uint8Array.fromBase64(base64).buffer);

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
