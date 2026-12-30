import { Line, LoadingManager, Mesh, Points, SkinnedMesh, Texture, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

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
