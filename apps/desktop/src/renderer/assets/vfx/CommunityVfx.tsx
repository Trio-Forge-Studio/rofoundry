import { useStudioLight } from "../StudioAxes.tsx";
import { decodeVfx, type Vfx } from "@rofoundry/contracts";
import { useEffect, useState } from "react";
import { useMessages } from "../../i18n/runtime.ts";
import type { AssetsApi } from "../useAssets.ts";
import { VfxStage } from "./VfxStage.tsx";

const allVisible: ReadonlySet<string> = new Set();
const unpack = (data: string) => decodeVfx(new TextDecoder().decode(Uint8Array.fromBase64(data)));

export default function CommunityVfx({
  id,
  file,
}: {
  id: string;
  file: AssetsApi["community"]["file"];
}) {
  const { assets: t } = useMessages();
  const [effect, setEffect] = useState<Vfx>();
  const [light, setLight] = useStudioLight();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void file(id, signal)
      .then(({ data }) => {
        if (!signal.aborted) setEffect(unpack(data));
      })
      .catch((cause: unknown) => {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : t.vfx.loadFailed);
      });
    return () => controller.abort();
  }, [id, file, t.vfx.loadFailed]);
  if (error) return <p role="alert">{error}</p>;
  if (!effect) return <p role="status">{t.vfx.loading}</p>;
  return (
    <VfxStage
      viewport="min-h-[clamp(210px,36vh,360px)]"
      effect={effect}
      source={t.community.collections.community}
      stale={false}
      hidden={allVisible}
      light={light}
      onLight={setLight}
    />
  );
}
