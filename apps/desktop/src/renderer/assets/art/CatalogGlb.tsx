import { useMessages } from "../../i18n/runtime.ts";
import type { AssetsApi } from "../useAssets.ts";
import { ArtPlayer } from "./ArtPlayer.tsx";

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
  return (
    <ArtPlayer
      request={{
        key: id,
        name,
        animated,
        load: async (signal) => {
          const asset = await file(id, signal);
          if (asset.mime !== "model/gltf-binary") throw new Error(t.assets.unsupported);
          return asset.data;
        },
      }}
    />
  );
}
