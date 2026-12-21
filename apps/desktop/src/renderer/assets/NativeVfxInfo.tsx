import type { AssetSample } from "@rofoundry/contracts";
import { Box } from "lucide-react";
import { useMessages } from "../i18n/runtime.ts";

export function NativeVfxInfo({ asset }: { asset: Pick<AssetSample, "nativeVfx" | "bytes"> }) {
  const { assets: t, tag } = useMessages();
  return (
    <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-line bg-panel p-6 text-center">
      <Box size={32} className="text-ember" />
      {asset.nativeVfx && (
        <div className="max-w-full break-all">
          <strong>{asset.nativeVfx.module}.rbxm</strong>
          <div className="mt-1 text-xs text-muted">
            {t.vfxPreset} {asset.nativeVfx.preset} ·{" "}
            {Math.ceil(asset.bytes / 1024).toLocaleString(tag)} KiB
          </div>
        </div>
      )}
      <p className="max-w-sm text-xs text-muted">{t.vfxWarning}</p>
    </section>
  );
}
