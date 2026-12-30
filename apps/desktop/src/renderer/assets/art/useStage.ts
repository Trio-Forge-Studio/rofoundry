import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { disposeGlb, openGlb } from "./glb.ts";
import { atRest, mountStage, type Stage, type StageInfo, type StageState } from "./stage.ts";

export type StageModel = {
  /** Changes with each revision. */
  key: string;
  /** Stays the same between the revisions of a model, so that the view stays too. */
  id: string;
  name: string;
  joints?: readonly string[];
  /** Plays the clip that the same file contains. */
  animated?: boolean;
  load: (signal: AbortSignal) => Promise<string>;
};
type Shown = StageInfo & Pick<StageModel, "key" | "id" | "name"> & { stage: Stage };

/** Puts one model at a time on a stage. The last one stays until the next is ready. */
export function useStage(model: StageModel | undefined) {
  const [stage, setStage] = useState<Stage>();
  const [lost, setLost] = useState(false);
  const [graphics, setGraphics] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Shown>();
  const [failed, setFailed] = useState<{ key: string; attempt: number; cause: unknown }>();
  const shown = loaded?.stage === stage ? loaded : undefined;

  const attach = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas) return undefined;
    let mounted: Stage;
    try {
      mounted = mountStage(canvas);
    } catch {
      setLost(true);
      return undefined;
    }
    setStage(mounted);
    function contextLost(event: Event) {
      event.preventDefault();
      release();
      setLost(true);
    }
    let live = true;
    function release() {
      if (!live) return;
      live = false;
      canvas?.removeEventListener("webglcontextlost", contextLost);
      mounted.dispose();
      setStage(undefined);
    }
    canvas.addEventListener("webglcontextlost", contextLost);
    return release;
  }, []);

  const render = useEffectEvent(async (target: Stage, turn: number, signal: AbortSignal) => {
    if (!model) return;
    const { key, id, name, joints = [], animated } = model;
    try {
      const data = await model.load(signal);
      signal.throwIfAborted();
      const gltf = await openGlb(data);
      const motion = animated ? await openGlb(data) : undefined;
      if (signal.aborted) {
        disposeGlb([...gltf.scenes, ...(motion?.scenes ?? [])]);
        return;
      }
      const info = target.show(gltf, joints, shown?.id === id);
      if (motion) {
        target.add(key, motion, true);
        target.play(key);
      }
      setFailed(undefined);
      setLoaded({ ...info, key, id, name, stage: target });
    } catch (cause) {
      if (!signal.aborted) setFailed({ key, attempt: turn, cause });
    }
  });
  const key = model?.key;
  useEffect(() => {
    if (!stage || key === undefined) return undefined;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void render(stage, attempt, controller.signal);
    });
    return () => controller.abort();
  }, [stage, key, attempt]);

  const failure = failed && failed.key === key && failed.attempt === attempt ? failed : undefined;
  const current = shown?.key === key && !failure ? shown : undefined;
  return {
    attach,
    /** The key of the canvas. A lost WebGL context needs a new one. */
    graphics,
    stage,
    lost,
    failure,
    shown,
    current,
    pending: key !== undefined && !current && !failure && !lost,
    retry: () => {
      if (lost) {
        setLost(false);
        setGraphics(graphics + 1);
      }
      setAttempt(attempt + 1);
    },
  };
}
export type StageControl = ReturnType<typeof useStage>;

const never = () => () => {};
/** Reads one value of the playback, so that a component renders only when that value changes. */
export function usePlayback<T extends string | number | boolean | undefined>(
  stage: Stage | undefined,
  read: (state: StageState) => T,
) {
  return useSyncExternalStore(stage?.subscribe ?? never, () => read(stage?.state() ?? atRest));
}
