import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Download, LoaderCircle, Minus, Pause, Play, Plus, RotateCcw } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { message } from "../Review.tsx";
import { mountArt, type PlaybackState } from "./artScene.ts";
import { disposeGlb, loadGlb } from "./glb.ts";
import "../model.css";
import "./art.css";

export type PreviewRequest = {
  key: string;
  name: string;
  animated: boolean;
  joints?: readonly string[];
  loop?: boolean;
  load: (signal: AbortSignal) => Promise<string>;
};

export function ArtPlayer({
  request,
  unavailable,
  idle,
  retryList,
  children,
}: {
  request?: PreviewRequest | undefined;
  unavailable?: string | undefined;
  idle?: string | undefined;
  retryList?: (() => void) | undefined;
  children?: (current: boolean) => ReactNode;
}) {
  const t = useMessages();
  const a = t.art;
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const scene = useRef<ReturnType<typeof mountArt> | undefined>(undefined);
  const [pose, setPose] = useState<PlaybackState>();
  const [shown, setShown] = useState<{ key: string; name: string; retry: number }>();
  const [failed, setFailed] = useState<{ key: string; retry: number; issue: string }>();
  const [lost, setLost] = useState(false);
  const [graphics, setGraphics] = useState(0);
  const [retry, setRetry] = useState(0);
  const [speed, setSpeed] = useState(1);
  const key = request?.key;
  const [recording, setRecording] = useState(false);
  const [recordError, setRecordError] = useState<string>();
  const capture = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    capture.current = key ? controller : undefined;
    return () => controller.abort();
  }, [key]);

  async function saveVideo() {
    const signal = capture.current?.signal;
    if (!request || !scene.current || recording || !signal || signal.aborted) return;
    setRecording(true);
    setRecordError(undefined);
    const video = await scene.current.video(signal).catch(() => undefined);
    setRecording(false);
    if (signal.aborted) return;
    if (!video) {
      setRecordError(request.key);
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(video);
    link.download = request.name.replace(/[^\p{L}\p{N} -]/gu, "_") + ".webm";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const render = useEffectEvent(
    async (target: HTMLCanvasElement, attempt: number, signal: AbortSignal) => {
      if (!request) return;
      try {
        const data = await request.load(signal);
        if (signal.aborted) return;
        const gltf = await loadGlb(Uint8Array.fromBase64(data).buffer);
        if (signal.aborted) {
          disposeGlb(gltf.scenes);
          return;
        }
        try {
          if (!scene.current) scene.current = mountArt(target, setPose);
        } catch {
          disposeGlb(gltf.scenes);
          setFailed({ key: request.key, retry: attempt, issue: a.webgl });
          return;
        }
        scene.current.speed(speed);
        scene.current.replace(gltf, request.animated, request.joints ?? [], request.loop);
        setFailed(undefined);
        setShown({ key: request.key, name: request.name, retry: attempt });
      } catch (error) {
        if (!signal.aborted)
          setFailed({ key: request.key, retry: attempt, issue: message(error, a.previewFailed) });
      }
    },
  );

  useEffect(() => {
    if (!canvas) return undefined;
    const contextLost = (event: Event) => {
      event.preventDefault();
      scene.current?.dispose();
      scene.current = undefined;
      setPose(undefined);
      setShown(undefined);
      setLost(true);
    };
    canvas.addEventListener("webglcontextlost", contextLost);
    return () => {
      canvas.removeEventListener("webglcontextlost", contextLost);
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, [canvas]);

  useEffect(() => {
    if (!canvas || key === undefined || unavailable || lost) return undefined;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void render(canvas, retry, controller.signal);
    });
    return () => controller.abort();
  }, [canvas, key, retry, unavailable, lost]);

  const failure = failed?.key === key && failed?.retry === retry ? failed.issue : undefined;
  const error = unavailable || (lost ? a.webgl : failure);
  const current = Boolean(!error && shown && shown.key === key && shown.retry === retry);
  const pending = key !== undefined && !current && !error;
  const seconds = (value: number) => value.toLocaleString(t.tag, { maximumFractionDigits: 2 });

  function retryPreview() {
    if (unavailable) retryList?.();
    else {
      if (lost) {
        setLost(false);
        setGraphics(graphics + 1);
      }
      setRetry(retry + 1);
    }
  }

  return (
    <div className="art-preview">
      <section className="art-stage" aria-label={a.preview} aria-busy={pending}>
        <canvas
          key={graphics}
          ref={setCanvas}
          tabIndex={shown ? 0 : -1}
          aria-label={t.assets.rotateKeys(shown?.name ?? request?.name ?? a.preview)}
          onKeyDown={(event) => {
            const viewer = scene.current;
            if (!viewer || event.altKey || event.ctrlKey || event.metaKey) return;
            const orbit = viewer.orbit;
            const angle = Math.PI / 12;
            switch (event.key) {
              case " ":
                viewer.toggle();
                break;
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
        {shown && (
          <div className="model-controls" role="group" aria-label={t.assets.camera}>
            <button
              type="button"
              aria-label={t.assets.zoomOut}
              onClick={() => scene.current?.orbit.dollyOut(0.8)}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              aria-label={t.assets.zoomIn}
              onClick={() => scene.current?.orbit.dollyIn(0.8)}
            >
              <Plus size={15} />
            </button>
            <button
              type="button"
              aria-label={t.assets.reset}
              onClick={() => scene.current?.orbit.reset()}
            >
              <RotateCcw size={14} />
            </button>
          </div>
        )}
        {(pending || error || !shown) && (
          <div className="art-preview-status">
            {pending && (
              <p role="status">
                <LoaderCircle size={14} className="animate-spin" /> {a.preparing}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {shown && !current && <p role="status">{a.stale(shown.name)}</p>}
            {!pending && !error && !shown && idle && <p role="status">{idle}</p>}
            {error && (!unavailable || retryList) && (
              <button type="button" className="secondary" onClick={retryPreview}>
                {t.assets.retry}
              </button>
            )}
          </div>
        )}
      </section>
      {shown && pose && (pose.duration > 0 || pose.hasBones) && (
        <div className="art-controls" role="group" aria-label={a.playback}>
          {pose.duration > 0 && (
            <>
              <button
                type="button"
                className="secondary"
                aria-label={pose.playing ? t.assets.pause : t.assets.play}
                onClick={() => scene.current?.toggle()}
              >
                {pose.playing ? <Pause size={15} /> : <Play size={15} />}
              </button>
              {current && pose.duration <= 60 && (
                <button
                  type="button"
                  className="secondary"
                  disabled={recording}
                  onClick={() => void saveVideo()}
                  title={recording ? a.recording : a.downloadMotion}
                  aria-label={recording ? a.recording : a.downloadMotion}
                >
                  {recording ? (
                    <LoaderCircle className="animate-spin" size={15} />
                  ) : (
                    <Download size={15} />
                  )}
                </button>
              )}
              <input
                type="range"
                className="art-timeline"
                aria-label={a.timeline}
                aria-valuetext={t.assets.vfx.seconds(seconds(pose.time))}
                min={0}
                max={pose.duration}
                step="any"
                value={pose.time}
                onChange={(event) => scene.current?.seek(event.target.valueAsNumber)}
              />
              <span className="art-time">
                {seconds(pose.time)} / {t.assets.vfx.seconds(seconds(pose.duration))}
              </span>
              <select
                aria-label={a.speed}
                value={speed}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setSpeed(value);
                  scene.current?.speed(value);
                }}
              >
                {[0.25, 0.5, 1, 1.5, 2].map((value) => (
                  <option value={value} key={value}>
                    {seconds(value)}×
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                aria-pressed={pose.rest}
                onClick={() => scene.current?.restPose()}
              >
                {a.rest}
              </button>
            </>
          )}
          {pose.hasBones && (
            <button
              type="button"
              className="secondary"
              aria-pressed={pose.bones}
              onClick={() => scene.current?.showBones()}
            >
              {a.bones}
            </button>
          )}
        </div>
      )}
      {recordError && recordError === key && <p role="alert">{a.recordingFailed}</p>}
      {children?.(current)}
    </div>
  );
}
