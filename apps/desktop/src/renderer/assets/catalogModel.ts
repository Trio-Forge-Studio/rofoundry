import {
  rbxmMime,
  vfxMime,
  type Asset,
  type AssetFile,
  type AssetMime,
  type AssetRevision,
  type Vfx,
} from "@rofoundry/contracts";
import {
  Box,
  Clapperboard,
  Image,
  LayoutGrid,
  Monitor,
  Music2,
  PanelsTopLeft,
  Shapes,
  Sparkles,
  Waves,
} from "../icons.tsx";
import type { Subject } from "./art/subjects.ts";

export const kindIcons = {
  thumbnail: Monitor,
  icon: Shapes,
  image: Image,
  model: Box,
  sound: Waves,
  music: Music2,
  vfx: Sparkles,
  animation: Clapperboard,
};

export const typeFilters = [
  { value: "all", Icon: LayoutGrid },
  { value: "thumbnail", Icon: kindIcons.thumbnail },
  { value: "ui", Icon: PanelsTopLeft },
  { value: "vfx", Icon: Sparkles },
  { value: "icon", Icon: kindIcons.icon },
  { value: "image", Icon: kindIcons.image },
  { value: "model", Icon: kindIcons.model },
  { value: "audio", Icon: kindIcons.sound },
] as const;

export type TypeFilter = (typeof typeFilters)[number]["value"];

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

/** An effect file that the stage can play. */
export type Effect = { file: string; effect: Vfx };

const includes = (name: string, query: string) =>
  name.toLowerCase().includes(query.trim().toLowerCase());

/** The worktree models of a catalog view. They have no review, so only "On Roblox" finds them. */
export function filterModels(models: readonly Subject[], { kind, status, query }: CatalogFilters) {
  if (kind !== "all" && kind !== "model") return [];
  return models.filter(
    ({ name, body, model = body, clips }) =>
      (status === "all" || (status === "uploaded" && "roblox" in model && model.roblox?.current)) &&
      (includes(name, query) || clips.some((clip) => includes(clip.name, query))),
  );
}

/** The worktree effects of a catalog view. They ship with the game, so no status finds them. */
export function filterEffects(effects: readonly Effect[], { kind, status, query }: CatalogFilters) {
  if ((kind !== "all" && kind !== "vfx") || status !== "all") return [];
  return effects.filter(({ effect }) => includes(effect.name, query));
}

export const formats = {
  "image/png": "PNG",
  "audio/wav": "WAV",
  "audio/mpeg": "MP3",
  "model/gltf-binary": "GLB",
  "model/fbx": "FBX",
  [rbxmMime]: "RBXM",
  [vfxMime]: "VFX JSON",
} satisfies Record<AssetMime, string>;

export function robloxFormatSupported(mime: AssetMime) {
  return mime === "image/png" || mime === "audio/mpeg" || mime === "model/fbx";
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export const downloadFile = ({ data, mime }: AssetFile, name: string) =>
  downloadBlob(new Blob([Uint8Array.fromBase64(data)], { type: mime }), name);

export function downloadName(revision: AssetRevision, mime: AssetMime) {
  if (mime === rbxmMime && revision.nativeVfx) return revision.nativeVfx.module + ".rbxm";
  const name = revision.name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "_");
  return `${name} - v${revision.version}.${formats[mime].toLowerCase()}`;
}
