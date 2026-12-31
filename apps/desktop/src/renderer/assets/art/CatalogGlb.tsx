import { useMessages } from "../../i18n/runtime.ts";
import type { AssetsApi } from "../useAssets.ts";
import { StageView } from "./StageView.tsx";
import { Transport } from "./Transport.tsx";
import { useStage } from "./useStage.ts";

export default function CatalogGlb({
  id,
  name,
  animated = false,
  file,
}: {
  id: string;
  name: string;
  animated?: boolean;
  file: AssetsApi["file"];
}) {
  const t = useMessages();
  const control = useStage({
    key: id,
    id,
    name,
    animated,
    load: async (signal) => {
      const asset = await file(id, signal);
      if (asset.mime !== "model/gltf-binary") throw new Error(t.assets.unsupported);
      return asset.data;
    },
  });
  return (
    <div className="grid min-w-0 gap-2.5">
      <StageView className="h-[clamp(210px,38vh,400px)]" control={control} name={name} />
      {animated && <Transport stage={control.stage} />}
    </div>
  );
}
