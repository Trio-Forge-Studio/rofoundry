import { useMessages } from "../i18n/runtime.ts";
import type { AssetSample } from "@rofoundry/contracts";
import { Box, LoaderCircle, Minus, Plus, RotateCcw, Rotate3D } from "../icons.tsx";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { mountModel } from "./modelScene.ts";
import type { AssetsApi } from "./useAssets.ts";
import { modelThumbnailKey, readThumbnail } from "./thumbnailCache.ts";
import { Button, IconButton } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";

const loadScene = () => import("./modelScene.ts");

type Viewer = Awaited<ReturnType<typeof mountModel>>;

/** A label or a control over the model. */
function Overlay({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "pointer-events-none absolute flex items-center gap-1.5 rounded-md bg-panel/87 px-2 py-1.5 text-xs leading-normal text-panel-ink/80",
        className,
      )}
      {...props}
    />
  );
}

export function ModelPreview({
  sample,
  file,
  className,
}: {
  sample: Pick<AssetSample, "id" | "name" | "generator" | "preview" | "mime" | "sha256">;
  file: AssetsApi["file"];
  /** Sets the size. The model fills its parent by default. */
  className?: string;
}) {
  const t = useMessages();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewer, setViewer] = useState<Viewer>();
  const [cached, setCached] = useState<{ key: string; image: string }>();
  const key = modelThumbnailKey(sample);
  const poster = sample.preview || (cached?.key === key && cached.image);
  useEffect(() => {
    if (sample.preview) return undefined;
    let active = true;
    void readThumbnail(key).then((image) => {
      if (active && image) setCached({ key, image });
    });
    return () => {
      active = false;
    };
  }, [key, sample.preview]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const orbit = viewer?.orbit;

  useEffect(() => {
    const target = canvas.current;
    if (!target) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    function fail() {
      if (signal.aborted) return;
      controller.abort();
      setViewer(undefined);
      setFailed(true);
    }
    target.addEventListener("webglcontextlost", fail, { signal });
    async function load(element: HTMLCanvasElement) {
      try {
        const [scene, asset] = await Promise.all([loadScene(), file(sample.id, signal)]);
        if (signal.aborted) return;
        const result = await scene.mountModel(element, asset, sample.generator, signal);
        if (!signal.aborted) setViewer(result);
      } catch {
        fail();
      }
    }
    const timer = window.setTimeout(() => void load(target), retry ? 0 : 100);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [sample.id, sample.generator, file, retry]);

  return (
    <section
      className={cn(
        "stage-backdrop relative isolate size-full min-w-0 overflow-hidden rounded-xl border border-edge",
        className,
      )}
      aria-label={t.assets.modelPreview}
    >
      <canvas
        className="absolute inset-0 size-full cursor-grab object-contain -outline-offset-3 active:cursor-grabbing"
        key={retry}
        ref={canvas}
        aria-label={t.assets.rotateKeys(sample.name)}
        tabIndex={viewer ? 0 : -1}
        onKeyDown={(event) => {
          if (!orbit || event.ctrlKey || event.metaKey || event.altKey) return;
          const angle = Math.PI / 12;
          switch (event.key) {
            case "ArrowLeft":
              orbit.rotateLeft(angle);
              break;
            case "ArrowRight":
              orbit.rotateLeft(-angle);
              break;
            case "ArrowUp":
              orbit.rotateUp(angle);
              break;
            case "ArrowDown":
              orbit.rotateUp(-angle);
              break;
            case "+":
            case "=":
              orbit.dollyIn(0.8);
              break;
            case "-":
              orbit.dollyOut(0.8);
              break;
            case "Home":
              orbit.reset();
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      />
      {viewer ? (
        <>
          <Overlay className="top-3 left-3 tabular-nums">
            <Box size={14} />
            {t.assets.triangles(viewer.triangles, t.tag)}
          </Overlay>
          <Overlay
            className="pointer-events-auto top-3 right-3 gap-0.5 border border-edge p-0.5"
            role="group"
            aria-label={t.assets.camera}
          >
            <IconButton
              type="button"
              aria-label={t.assets.zoomOut}
              title={t.assets.zoomOutKey}
              onClick={() => viewer.orbit.dollyOut(0.8)}
            >
              <Minus size={15} />
            </IconButton>
            <IconButton
              type="button"
              aria-label={t.assets.zoomIn}
              title={t.assets.zoomInKey}
              onClick={() => viewer.orbit.dollyIn(0.8)}
            >
              <Plus size={15} />
            </IconButton>
            <IconButton
              type="button"
              className="ml-1"
              aria-label={t.assets.reset}
              title={t.assets.resetKey}
              onClick={() => viewer.orbit.reset()}
            >
              <RotateCcw size={14} />
            </IconButton>
          </Overlay>
          <Overlay className="bottom-3 left-3">
            <Rotate3D size={15} />
            {t.assets.rotate}
          </Overlay>
        </>
      ) : (
        <>
          {poster && (
            <img
              className="absolute inset-0 size-full object-contain"
              src={poster}
              alt={sample.name}
              draggable={false}
            />
          )}
          <Overlay
            className="pointer-events-auto bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap"
            role="status"
          >
            {failed ? (
              <>
                {poster ? t.assets.staticOnly : t.assets.unavailable}
                <Button
                  type="button"
                  variant="link"
                  size="inline"
                  onClick={() => {
                    setFailed(false);
                    setRetry(retry + 1);
                  }}
                >
                  {t.assets.retry}
                </Button>
              </>
            ) : (
              <>
                <LoaderCircle size={14} className="animate-spin" />
                {t.assets.loadingModel}
              </>
            )}
          </Overlay>
        </>
      )}
    </section>
  );
}
