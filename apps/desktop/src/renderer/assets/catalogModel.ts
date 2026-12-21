import {
  rbxmMime,
  vfxMime,
  rigMime,
  animationMime,
  type Asset,
  type AssetFile,
  type AssetMime,
  type AssetRevision,
} from "@rofoundry/contracts";
import {
  Box,
  Clapperboard,
  Image,
  LayoutGrid,
  Monitor,
  Music2,
  Network,
  PanelsTopLeft,
  Shapes,
  Sparkles,
  Waves,
} from "lucide-react";

export const kindIcons = {
  thumbnail: Monitor,
  icon: Shapes,
  image: Image,
  model: Box,
  sound: Waves,
  music: Music2,
  vfx: Sparkles,
  rig: Network,
  animation: Clapperboard,
};

export const typeFilters = [
  { value: "all", Icon: LayoutGrid },
  { value: "thumbnail", Icon: kindIcons.thumbnail },
  { value: "ui", Icon: PanelsTopLeft },
  { value: "animation", Icon: kindIcons.animation },
  { value: "rig", Icon: kindIcons.rig },
  { value: "vfx", Icon: Sparkles },
  { value: "icon", Icon: kindIcons.icon },
  { value: "image", Icon: kindIcons.image },
  { value: "model", Icon: kindIcons.model },
  { value: "audio", Icon: kindIcons.sound },
] as const;

export type TypeFilter = (typeof typeFilters)[number]["value"];

export function isPlayback(kind: TypeFilter) {
  return kind === "vfx" || kind === "animation" || kind === "rig";
}

export type StatusFilter = AssetRevision["status"] | "all" | "favorites";

export interface CatalogFilters {
  readonly kind: TypeFilter;
  readonly status: StatusFilter;
  readonly query: string;
}

export const emptyFilters: CatalogFilters = { kind: "all", status: "all", query: "" };

export function filterAssets(assets: readonly Asset[], { kind, status, query }: CatalogFilters) {
  const term = query.trim().toLowerCase();
  if (term === "" && kind === "all" && status === "all") return assets;
  return assets.filter(
    (asset) =>
      (kind === "all" ||
        asset.kind === kind ||
        (kind === "audio" && (asset.kind === "sound" || asset.kind === "music"))) &&
      (status === "all" ||
        (status === "favorites" ? asset.favorite : asset.revisions[0].status === status)) &&
      (term === "" || asset.name.toLowerCase().includes(term)),
  );
}

export const formats = {
  "image/png": "PNG",
  "audio/wav": "WAV",
  "audio/mpeg": "MP3",
  "model/gltf-binary": "GLB",
  "model/fbx": "FBX",
  [rbxmMime]: "RBXM",
  [rigMime]: "Rig JSON",
  [animationMime]: "Animation JSON",
  [vfxMime]: "VFX JSON",
} satisfies Record<AssetMime, string>;

export function robloxFormatSupported(mime: AssetMime) {
  return mime === "image/png" || mime === "audio/mpeg" || mime === "model/fbx";
}

export function downloadFile(file: AssetFile, name: string) {
  const blob = new Blob([Uint8Array.fromBase64(file.data)], { type: file.mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function downloadName(revision: AssetRevision, mime: AssetMime) {
  if (mime === rbxmMime && revision.nativeVfx) return revision.nativeVfx.module + ".rbxm";
  const name = revision.name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "_");
  return `${name} - v${revision.version}.${formats[mime].toLowerCase()}`;
}
