import { useEffect, useEffectEvent, useState } from "react";
import { cachedThumbnail } from "../thumbnailCache.ts";

/** A small picture of a model in a worktree, once it is ready. `load` is absent without a thread. */
export function useArtThumbnail(
  { file, sha256 }: { file: string; sha256: string },
  load: ((signal: AbortSignal) => Promise<string>) | undefined,
) {
  const [image, setImage] = useState<string>();
  const id = `art-2:${file}:${sha256}`;
  const ready = load !== undefined;
  const render = useEffectEvent(async (signal: AbortSignal) => {
    // The catalog opens without the 3D code.
    const [{ openGlb }, { snapshotGlb }] = await Promise.all([
      import("./glb.ts"),
      import("./stage.ts"),
    ]);
    return snapshotGlb(await openGlb(await load!(signal)));
  });
  useEffect(() => {
    if (!ready) return undefined;
    const controller = new AbortController();
    cachedThumbnail(id, controller.signal, () => render(controller.signal)).then(
      (data) => {
        if (!controller.signal.aborted) setImage(data);
      },
      // The icon stays.
      () => undefined,
    );
    return () => controller.abort();
  }, [id, ready]);
  return image;
}
