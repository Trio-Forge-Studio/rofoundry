import { StudioAxes } from "../StudioAxes.tsx";
import type { Vfx } from "@rofoundry/contracts";
import { AlertTriangle, Moon, Pause, Play, RotateCcw, Scan, Sun } from "../../icons.tsx";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMessages } from "../../i18n/runtime.ts";
import { Select } from "../../ui/select.tsx";
import { mountVfx } from "./scene.ts";

const speeds = ["0.25", "0.5", "1", "2"] as const;
type Speed = (typeof speeds)[number];

export function VfxStage({
  effect,
  source,
  stale,
  hidden,
  light,
  onLight,
}: {
  effect: Vfx;
  source: string;
  stale: boolean;
  hidden: ReadonlySet<string>;
  light: boolean;
  onLight: (light: boolean) => void;
}) {
  const t = useMessages();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const mounted = useRef<{ scene: ReturnType<typeof mountVfx>; effect: Vfx } | null>(null);
  const elapsed = useRef(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>("1");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const timeFormat = useMemo(
    () => new Intl.NumberFormat(t.tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    [t.tag],
  );
  const speedFormat = useMemo(() => new Intl.NumberFormat(t.tag), [t.tag]);
  const playLabel = playing ? t.assets.pause : t.assets.play;
  const lightLabel = light ? t.assets.vfx.dark : t.assets.vfx.light;

  function draw(next: number) {
    elapsed.current = next;
    mounted.current?.scene.draw(next, hidden);
    setTime(next);
  }

  const mount = useEffectEvent((target: HTMLCanvasElement) => {
    mounted.current = { scene: mountVfx(target, effect), effect };
  });

  useLayoutEffect(() => {
    if (!canvas) return undefined;
    function dispose() {
      mounted.current?.scene.dispose();
      mounted.current = null;
    }
    function fail() {
      dispose();
      setFailed(true);
    }
    canvas.addEventListener("webglcontextlost", fail);
    try {
      mount(canvas);
    } catch {
      fail();
    }
    return () => {
      canvas.removeEventListener("webglcontextlost", fail);
      dispose();
    };
  }, [canvas]);

  useLayoutEffect(() => {
    const current = mounted.current;
    if (!canvas || !current) return;
    if (current.effect !== effect) {
      current.scene.setEffect(effect);
      current.effect = effect;
    }
    current.scene.setLight(light);
    const next = Math.min(elapsed.current, effect.duration);
    elapsed.current = next;
    current.scene.draw(next, hidden);
    setTime(next);
  }, [canvas, effect, hidden, light]);

  const tick = useEffectEvent((delta: number) => {
    draw((elapsed.current + delta * Number(speed)) % effect.duration);
  });

  useEffect(() => {
    if (!canvas || !playing || failed) return undefined;
    let frame = 0;
    let last: number | undefined;
    let inView = true;
    function animate(now: number) {
      if (last !== undefined) tick((now - last) / 1_000);
      last = now;
      frame = requestAnimationFrame(animate);
    }
    function syncVisibility() {
      cancelAnimationFrame(frame);
      last = undefined;
      if (inView && !document.hidden) frame = requestAnimationFrame(animate);
    }
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? false;
      syncVisibility();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
      cancelAnimationFrame(frame);
    };
  }, [canvas, playing, failed]);

  const position = timeFormat.format(time);
  const duration = timeFormat.format(effect.duration);

  return (
    <section className="vfx-stage" aria-label={t.assets.vfx.preview}>
      <header className="vfx-stage-header">
        <div className="vfx-stage-title">
          <h2 title={effect.name}>{effect.name}</h2>
          <p title={source}>
            {t.assets.vfx.simulation} · {source}
          </p>
        </div>
        <div className="vfx-stage-tools" role="group" aria-label={t.assets.camera}>
          <button
            type="button"
            className="m5-catalog-button m5-catalog-icon"
            title={lightLabel}
            aria-label={lightLabel}
            onClick={() => onLight(!light)}
          >
            {light ? <Moon size={16} /> : <Sun size={16} />}
          </button>
          <button
            type="button"
            className="m5-catalog-button m5-catalog-icon"
            title={t.assets.vfx.camera}
            aria-label={t.assets.vfx.camera}
            disabled={failed}
            onClick={() => mounted.current?.scene.reset()}
          >
            <Scan size={16} />
          </button>
        </div>
      </header>
      <div className="vfx-viewport" data-light={light}>
        <canvas
          key={retry}
          ref={setCanvas}
          aria-label={t.assets.vfx.preview}
          aria-description={t.assets.vfx.keys}
          tabIndex={failed ? -1 : 0}
          onKeyDown={(event) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key !== " " && event.key !== "Home") return;
            event.preventDefault();
            if (event.repeat) return;
            if (event.key === " ") setPlaying(!playing);
            else mounted.current?.scene.reset();
          }}
        />
        {!failed && <StudioAxes />}
        {!failed && !stale && (
          <p className="vfx-stale vfx-limit" role="status">
            {t.assets.vfx.limited}
          </p>
        )}
        {stale && (
          <p className="vfx-stale" role="status">
            <AlertTriangle size={14} /> {t.assets.vfx.stale}
          </p>
        )}
        {failed && (
          <div className="vfx-viewport-status">
            <p role="alert">{t.assets.vfx.webgl}</p>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setFailed(false);
                setRetry(retry + 1);
              }}
            >
              {t.assets.retry}
            </button>
          </div>
        )}
        {!failed && (
          <p className="vfx-guide" aria-hidden>
            {t.assets.vfx.guide}
          </p>
        )}
      </div>
      <div className="vfx-playback">
        <button
          type="button"
          className="vfx-play"
          title={playLabel}
          aria-label={playLabel}
          disabled={failed}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? (
            <Pause size={15} fill="currentColor" />
          ) : (
            <Play size={15} fill="currentColor" />
          )}
        </button>
        <button
          type="button"
          className="m5-catalog-button m5-catalog-icon"
          title={t.assets.vfx.replay}
          aria-label={t.assets.vfx.replay}
          disabled={failed}
          onClick={() => {
            draw(0);
            setPlaying(true);
          }}
        >
          <RotateCcw size={15} />
        </button>
        <input
          className="vfx-scrubber"
          type="range"
          min={0}
          max={effect.duration}
          step={0.001}
          value={time}
          aria-label={t.assets.seek}
          aria-valuetext={t.assets.position(
            t.assets.vfx.seconds(position),
            t.assets.vfx.seconds(duration),
          )}
          disabled={failed}
          onChange={(event) => {
            setPlaying(false);
            draw(event.currentTarget.valueAsNumber);
          }}
        />
        <span className="vfx-time" aria-hidden>
          {position} <span>/</span> {t.assets.vfx.seconds(duration)}
        </span>
        <Select<Speed>
          label={t.assets.vfx.speed}
          value={speed}
          items={speeds.map((value) => ({ value, label: speedFormat.format(Number(value)) + "×" }))}
          onValueChange={setSpeed}
          disabled={failed}
        />
      </div>
    </section>
  );
}
