import {
  decodeVfx,
  vfxMime,
  type AssetFile,
  type AssetSample,
  type Vfx,
} from "@rofoundry/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../ui/cn.ts";
import { cachedThumbnail, modelThumbnailKey, vfxThumbnailKey } from "./thumbnailCache.ts";
import type { AssetsApi } from "./useAssets.ts";

type Props = {
  fallback: ReactNode;
  /** Sets the size, or the place in a positioned frame. */
  className?: string;
} & (
  | { effect: Vfx; asset?: never; file?: never }
  | {
      effect?: never;
      asset: Pick<AssetSample, "id" | "mime" | "sha256"> & Partial<Pick<AssetSample, "generator">>;
      file: AssetsApi["file"];
    }
);

async function renderVfx(effect: Vfx, signal: AbortSignal) {
  const { snapshotVfx } = await import("./vfx/scene.ts");
  signal.throwIfAborted();
  return snapshotVfx(effect);
}

async function renderFile(
  source: AssetFile,
  generator: AssetSample["generator"],
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (source.mime === vfxMime) {
    const effect = decodeVfx(new TextDecoder().decode(Uint8Array.fromBase64(source.data)));
    return renderVfx(effect, signal);
  }
  const { snapshotModel } = await import("./modelScene.ts");
  signal.throwIfAborted();
  return snapshotModel(source, generator, signal);
}

async function localThumbnail(effect: string, signal: AbortSignal) {
  const bytes = new TextEncoder().encode(effect);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
  return cachedThumbnail(vfxThumbnailKey(hash), signal, () => renderVfx(decodeVfx(effect), signal));
}

export function AssetThumbnail({ effect: document, asset, file, fallback, className }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState<string>();
  // Each read of a worktree makes a new object, so the text tells whether the effect changed.
  const effect = document && JSON.stringify(document);
  const { id, mime, sha256, generator = "community" } = asset ?? {};
  useEffect(() => {
    const target = ref.current;
    if (!target) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      if (effect) return localThumbnail(effect, signal);
      if (!id || !sha256 || !mime || !file) return undefined;
      const key =
        mime === vfxMime ? vfxThumbnailKey(sha256) : modelThumbnailKey({ generator, mime, sha256 });
      return cachedThumbnail(key, signal, async () =>
        renderFile(await file(id, signal), generator, signal),
      );
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void load()
        .then((value) => {
          if (!signal.aborted) setImage(value);
        })
        .catch(() => {
          if (!signal.aborted) setImage(undefined);
        });
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [effect, id, mime, sha256, generator, file]);
  return (
    <span
      data-slot="asset-thumbnail"
      className={cn("grid grid-cols-1 grid-rows-1 place-items-center", className)}
      ref={ref}
    >
      {image ? (
        <img
          alt=""
          src={image}
          decoding="async"
          draggable={false}
          className="size-full object-contain"
        />
      ) : (
        fallback
      )}
    </span>
  );
}
