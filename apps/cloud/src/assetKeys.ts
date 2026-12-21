const extensions: Record<string, string> = {
  "image/png": "png",
  "model/gltf-binary": "glb",
  "model/fbx": "fbx",
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
};

export function uploadKey(kind: string, mime: string, digest: string) {
  const extension = extensions[mime];
  if (!extension) throw new Error("Unsupported contribution format");
  return `${kind}s/${digest}.${extension}`;
}

export function libraryKey(type: "thumbnail" | "flipbook" | "model", name: string, digest: string) {
  const folder = type === "thumbnail" ? "thumbnails" : `vfx/${type}s`;
  const extension = type === "model" ? "rbxm" : "png";
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 80)
    .replace(/^-|-$/g, "");
  return `${folder}/${slug || type}--${digest}.${extension}`;
}
