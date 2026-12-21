import {
  decodeAnimation,
  decodeRig,
  rigMime,
  type AnimationClip,
  type RigModel,
} from "@rofoundry/contracts";
import { useEffect, useState } from "react";
import { useMessages } from "../../i18n/runtime.ts";
import type { AssetsApi } from "../useAssets.ts";
import { AnimationPlayer } from "./AnimationPlayer.tsx";
import { RigPreview } from "./RigViewer.tsx";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { mountAnimation } from "./scene.ts";

function decode(data: string, mime: string) {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.fromBase64(data));
  return mime === rigMime ? decodeRig(source) : decodeAnimation(source);
}

export function snapshot(canvas: HTMLCanvasElement, data: string, mime: string) {
  const document = decode(data, mime);
  const clip = "joints" in document ? rigPlayback(document, document.clips[0]) : document;
  const stage = mountAnimation(canvas, clip);
  try {
    stage.draw(clip.duration / 3, null, false);
    stage.reset();
    return canvas.toDataURL("image/webp");
  } finally {
    stage.dispose();
  }
}

export default function CommunityMotion({
  id,
  file,
}: {
  id: string;
  file: AssetsApi["community"]["file"];
}) {
  const t = useMessages();
  const [document, setDocument] = useState<RigModel | AnimationClip>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void file(id, signal)
      .then(({ data, mime }) => {
        if (!signal.aborted) setDocument(decode(data, mime));
      })
      .catch((cause: unknown) => {
        if (!signal.aborted)
          setError(cause instanceof Error ? cause.message : t.assets.operationFailed);
      });
    return () => controller.abort();
  }, [id, file, t.assets.operationFailed]);
  if (error) return <p role="alert">{error}</p>;
  if (!document) return <p role="status">{t.assets.loading}</p>;
  const source = t.assets.community.collections.community;
  return "joints" in document ? (
    <RigPreview model={document} source={source} stale={false} />
  ) : (
    <AnimationPlayer clip={document} source={source} library={null} stale={false} />
  );
}
