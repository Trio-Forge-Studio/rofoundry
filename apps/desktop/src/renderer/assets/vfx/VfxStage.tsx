import { StudioAxes } from "../StudioAxes.tsx";
import type { Vfx } from "@rofoundry/contracts";
import { AlertTriangle, Moon, Pause, Play, RotateCcw, Scan, Sun } from "../../icons.tsx";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMessages } from "../../i18n/runtime.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { cn } from "../../ui/cn.ts";
import { Select } from "../../ui/select.tsx";
import { Slider } from "../../ui/slider.tsx";
import { mountVfx } from "./scene.ts";

const speeds = ["0.25", "0.5", "1", "2"] as const;
type Speed = (typeof speeds)[number];

const notice =
  "pointer-events-none absolute top-2.5 left-3 max-w-[calc(100%-24px)] items-center gap-1.5 rounded-sm bg-warning-panel px-2 py-1 text-2xs leading-normal text-warning";

export function VfxStage({
  effect,
  source,
  stale,
  hidden,
  light,
  onLight,
  viewport,
}: {
  effect: Vfx;
  source: string;
  stale: boolean;
  hidden: ReadonlySet<string>;
  light: boolean;
  onLight: (light: boolean) => void;
  /** Classes that set the height of the 3D view. */
  viewport: string;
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
    <section
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-edge bg-panel text-panel-ink shadow-lift"
      aria-label={t.assets.vfx.preview}
    >
      <header className="flex flex-none items-center gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base leading-snug font-bold" title={effect.name}>
            {effect.name}
          </h2>
          <p className="mt-0.5 truncate text-2xs leading-normal text-panel-muted" title={source}>
            {t.assets.vfx.simulation} · {source}
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label={t.assets.camera}>
          <IconButton
            type="button"
            title={lightLabel}
            aria-label={lightLabel}
            onClick={() => onLight(!light)}
          >
            {light ? <Moon size={16} /> : <Sun size={16} />}
          </IconButton>
          <IconButton
            type="button"
            title={t.assets.vfx.camera}
            aria-label={t.assets.vfx.camera}
            disabled={failed}
            onClick={() => mounted.current?.scene.reset()}
          >
            <Scan size={16} />
          </IconButton>
        </div>
      </header>
      <div
        className={cn(
          "stage-backdrop relative flex-1 border-y border-edge text-stage-ink",
          viewport,
        )}
        data-light={light}
      >
        <canvas
          className="peer absolute inset-0 size-full cursor-grab touch-none -outline-offset-2 active:cursor-grabbing"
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
          <p className={cn(notice, "hidden peer-data-limited:flex")} role="status">
            {t.assets.vfx.limited}
          </p>
        )}
        {stale && (
          <p className={cn(notice, "flex")} role="status">
            <AlertTriangle size={14} /> {t.assets.vfx.stale}
          </p>
        )}
        {failed && (
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 p-6 text-center text-sm">
            <p role="alert">{t.assets.vfx.webgl}</p>
            <Button
              type="button"
              onClick={() => {
                setFailed(false);
                setRetry(retry + 1);
              }}
            >
              {t.assets.retry}
            </Button>
          </div>
        )}
        {!failed && (
          <p
            className="pointer-events-none absolute bottom-2.5 left-3 max-w-[calc(100%-24px)] rounded-sm bg-stage/90 px-2 py-1 text-2xs leading-normal"
            aria-hidden
          >
            {t.assets.vfx.guide}
          </p>
        )}
      </div>
      <div className="flex flex-none flex-wrap items-center gap-2 px-3 py-2.5">
        <IconButton
          type="button"
          tone="primary"
          size="lg"
          title={playLabel}
          aria-label={playLabel}
          disabled={failed}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause size={15} filled /> : <Play size={15} filled />}
        </IconButton>
        <IconButton
          type="button"
          title={t.assets.vfx.replay}
          aria-label={t.assets.vfx.replay}
          disabled={failed}
          onClick={() => {
            draw(0);
            setPlaying(true);
          }}
        >
          <RotateCcw size={15} />
        </IconButton>
        <Slider
          className="w-0 min-w-16.5 flex-1"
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
        <span className="text-2xs whitespace-nowrap text-panel-muted tabular-nums" aria-hidden>
          {position} <span className="mx-0.5">/</span> {t.assets.vfx.seconds(duration)}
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
