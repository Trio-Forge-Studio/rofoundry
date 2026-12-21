import type { AnimationClip, AnimationJoint, AnimationTrack } from "@rofoundry/contracts";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Diamond,
  Download,
  FileCode,
  Moon,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Scan,
  SkipBack,
  SkipForward,
  Spline,
  Sun,
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useMessages } from "../../i18n/runtime.ts";
import { Select } from "../../ui/select.tsx";
import { downloadAnimation } from "./export.ts";
import { mountAnimation } from "./scene.ts";
import "./player.css";

const speeds = ["0.25", "0.5", "1", "2"] as const;
const frameDuration = 1 / 30;
type Speed = (typeof speeds)[number];

type MountedScene = {
  scene: ReturnType<typeof mountAnimation>;
  clip: AnimationClip;
  light?: boolean;
};

function IconButton({
  label,
  children,
  disabled,
  pressed,
  primary,
  onClick,
}: {
  label: string;
  children: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
  primary?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="animation-icon"
      data-primary={primary}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const TimelineKeys = memo(function TimelineKeys({
  track,
  duration,
  disabled,
  onSeek,
}: {
  track: AnimationTrack | undefined;
  duration: number;
  disabled: boolean;
  onSeek: (time: number) => void;
}) {
  const t = useMessages();
  const precision = useMemo(
    () => new Intl.NumberFormat(t.tag, { maximumSignificantDigits: 17 }),
    [t.tag],
  );
  return (
    <div className="animation-key-lane">
      {track?.keys.map(({ time }) => {
        const label = t.animation.keyAt(t.assets.vfx.seconds(precision.format(time)));
        return (
          <button
            type="button"
            className="animation-key"
            key={time}
            style={{ left: (time / duration) * 100 + "%" }}
            title={label}
            aria-label={label}
            tabIndex={-1}
            disabled={disabled}
            onClick={() => onSeek(time)}
          />
        );
      })}
    </div>
  );
});

export function AnimationPlayer({
  clip,
  source,
  stale,
  library,
}: {
  clip: AnimationClip;
  source: string;
  stale: boolean;
  library: ReactNode;
}) {
  const t = useMessages();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const mounted = useRef<MountedScene | null>(null);
  const playhead = useRef(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [loopOverride, setLoopOverride] = useState<boolean>();
  const [speed, setSpeed] = useState<Speed>("1");
  const [selection, setSelection] = useState<AnimationJoint | null>(null);
  const [joints, setJoints] = useState(false);
  const [light, setLight] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const activeTrack = clip.tracks.find(({ joint }) => joint === selection) ?? clip.tracks[0];
  const selected = activeTrack?.joint ?? null;
  const looping = loopOverride ?? clip.loop;
  const duration = clip.duration;
  const position = Math.min(time, duration);
  const previousKey = activeTrack?.keys.findLast((key) => key.time < position);
  const nextKey = activeTrack?.keys.find((key) => key.time > position);
  const timeFormat = useMemo(
    () => new Intl.NumberFormat(t.tag, { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
    [t.tag],
  );
  const speedItems = useMemo(() => {
    const format = new Intl.NumberFormat(t.tag);
    return speeds.map((value) => ({ value, label: format.format(Number(value)) + "×" }));
  }, [t.tag]);
  const playLabel = playing ? t.assets.pause : t.assets.play;
  const lightLabel = light ? t.assets.vfx.dark : t.assets.vfx.light;

  const draw = useCallback(
    (next: number) => {
      playhead.current = next;
      mounted.current?.scene.draw(next, selected, joints);
      setTime(next);
    },
    [selected, joints],
  );

  const seek = useCallback(
    (next: number) => {
      setPlaying(false);
      draw(Math.min(duration, Math.max(0, next)));
    },
    [duration, draw],
  );

  function stepFrame(direction: -1 | 1) {
    seek(playhead.current + direction * frameDuration);
  }

  function togglePlayback() {
    if (!playing && playhead.current >= duration) draw(0);
    setPlaying(!playing);
  }

  function replay() {
    draw(0);
    setPlaying(true);
  }

  const mount = useEffectEvent((target: HTMLCanvasElement) => {
    mounted.current = { scene: mountAnimation(target, clip), clip };
    if (retry > 0) target.focus();
  });

  useLayoutEffect(() => {
    if (!canvas) return undefined;
    function dispose() {
      const current = mounted.current;
      mounted.current = null;
      current?.scene.dispose();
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
    if (current.clip !== clip) {
      current.scene.setClip(clip);
      current.clip = clip;
    }
    if (current.light !== light) {
      current.scene.setLight(light);
      current.light = light;
    }
    const next = Math.min(playhead.current, clip.duration);
    draw(next);
    if (!looping && next === clip.duration) setPlaying(false);
  }, [canvas, clip, draw, light, looping]);

  const tick = useEffectEvent((delta: number) => {
    if (!mounted.current) return false;
    const next = playhead.current + delta * Number(speed);
    if (looping) {
      draw(next % duration);
    } else if (next >= duration) {
      draw(duration);
      setPlaying(false);
      return false;
    } else {
      draw(next);
    }
    return true;
  });

  useEffect(() => {
    if (!canvas || !playing || failed) return undefined;
    let frame = 0;
    let last: number | undefined;
    let inView = true;
    function animate(now: number) {
      if (last !== undefined && !tick((now - last) / 1_000)) return;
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

  const atTime = timeFormat.format(position);
  const endTime = t.assets.vfx.seconds(timeFormat.format(duration));
  const timelineStyle: CSSProperties & { "--animation-progress": string } = {
    "--animation-progress": (position / duration) * 100 + "%",
  };

  return (
    <div className="animation-player">
      <div className="animation-layout">
        <section className="animation-stage" aria-label={t.animation.preview}>
          <header className="animation-header">
            <div className="animation-heading">
              <div>
                <h2 title={clip.name}>{clip.name}</h2>
                <span className="animation-rig">{clip.rig}</span>
              </div>
              <p title={source}>
                <FileCode size={13} aria-hidden />
                <span>{source}</span>
              </p>
            </div>
            <button
              type="button"
              className="animation-export"
              aria-label={t.animation.export}
              title={t.animation.export}
              disabled={stale}
              onClick={() => downloadAnimation(clip)}
            >
              <Download size={15} aria-hidden />
              <span>{t.animation.export}</span>
            </button>
          </header>
          {stale && (
            <p className="animation-stale" role="status">
              <AlertTriangle size={15} aria-hidden /> {t.animation.stale}
            </p>
          )}
          <div className="animation-viewport" data-light={light}>
            <canvas
              key={retry}
              ref={setCanvas}
              aria-label={t.animation.preview}
              aria-description={t.animation.keys}
              tabIndex={failed ? -1 : 0}
              onKeyDown={(event) => {
                if (failed || event.ctrlKey || event.metaKey || event.altKey) return;
                switch (event.key) {
                  case " ":
                    if (!event.repeat) togglePlayback();
                    break;
                  case ",":
                    stepFrame(-1);
                    break;
                  case ".":
                    stepFrame(1);
                    break;
                  case "Home":
                    if (!event.repeat) mounted.current?.scene.reset();
                    break;
                  default:
                    return;
                }
                event.preventDefault();
              }}
            />
            {failed ? (
              <div className="animation-viewport-error">
                <AlertTriangle size={24} aria-hidden />
                <p role="alert">{t.animation.webgl}</p>
                <button
                  type="button"
                  className="animation-export"
                  onClick={() => {
                    setFailed(false);
                    setRetry(retry + 1);
                  }}
                >
                  {t.assets.retry}
                </button>
              </div>
            ) : (
              <>
                <div className="animation-viewport-tools" role="group" aria-label={t.assets.camera}>
                  <IconButton
                    label={t.animation.joints}
                    pressed={joints}
                    onClick={() => setJoints(!joints)}
                  >
                    <Spline size={16} aria-hidden />
                  </IconButton>
                  <IconButton label={lightLabel} onClick={() => setLight(!light)}>
                    {light ? <Moon size={16} aria-hidden /> : <Sun size={16} aria-hidden />}
                  </IconButton>
                  <IconButton
                    label={t.assets.vfx.camera}
                    onClick={() => mounted.current?.scene.reset()}
                  >
                    <Scan size={16} aria-hidden />
                  </IconButton>
                </div>
                <p className="animation-guide">{t.assets.vfx.guide}</p>
              </>
            )}
          </div>
          <div className="animation-controls" role="group" aria-label={t.animation.playback}>
            <div className="animation-timeline-label">
              <Diamond size={12} aria-hidden />
              <span title={selected ?? undefined}>{selected}</span>
              <div className="animation-key-controls">
                <IconButton
                  label={t.animation.previousKey}
                  disabled={failed || !previousKey}
                  onClick={() => previousKey && seek(previousKey.time)}
                >
                  <ChevronLeft size={15} aria-hidden />
                </IconButton>
                <IconButton
                  label={t.animation.nextKey}
                  disabled={failed || !nextKey}
                  onClick={() => nextKey && seek(nextKey.time)}
                >
                  <ChevronRight size={15} aria-hidden />
                </IconButton>
              </div>
              <span className="animation-time" aria-hidden>
                <strong>{atTime}</strong> / {endTime}
              </span>
            </div>
            <div className="animation-timeline" style={timelineStyle}>
              <input
                type="range"
                min={0}
                max={duration}
                step="any"
                value={position}
                aria-label={t.assets.seek}
                aria-valuetext={t.assets.position(t.assets.vfx.seconds(atTime), endTime)}
                disabled={failed}
                onPointerDown={() => setPlaying(false)}
                onChange={(event) => seek(event.currentTarget.valueAsNumber)}
                onKeyDown={(event) => {
                  if (event.ctrlKey || event.metaKey || event.altKey) return;
                  switch (event.key) {
                    case "ArrowLeft":
                    case "ArrowDown":
                      stepFrame(-1);
                      break;
                    case "ArrowRight":
                    case "ArrowUp":
                      stepFrame(1);
                      break;
                    case "Home":
                      seek(0);
                      break;
                    case "End":
                      seek(duration);
                      break;
                    default:
                      return;
                  }
                  event.preventDefault();
                }}
              />
              <TimelineKeys
                track={activeTrack}
                duration={duration}
                disabled={failed}
                onSeek={seek}
              />
            </div>
            <div className="animation-transport">
              <div>
                <IconButton
                  label={t.animation.previousFrame}
                  disabled={failed}
                  onClick={() => stepFrame(-1)}
                >
                  <SkipBack size={15} aria-hidden />
                </IconButton>
                <IconButton label={playLabel} disabled={failed} primary onClick={togglePlayback}>
                  {playing ? (
                    <Pause size={15} fill="currentColor" aria-hidden />
                  ) : (
                    <Play size={15} fill="currentColor" aria-hidden />
                  )}
                </IconButton>
                <IconButton
                  label={t.animation.nextFrame}
                  disabled={failed}
                  onClick={() => stepFrame(1)}
                >
                  <SkipForward size={15} aria-hidden />
                </IconButton>
                <IconButton label={t.assets.vfx.replay} disabled={failed} onClick={replay}>
                  <RotateCcw size={15} aria-hidden />
                </IconButton>
              </div>
              <div>
                <IconButton
                  label={t.assets.loop}
                  pressed={looping}
                  disabled={failed}
                  onClick={() => setLoopOverride(!looping)}
                >
                  <Repeat size={16} aria-hidden />
                </IconButton>
                <Select<Speed>
                  label={t.assets.vfx.speed}
                  value={speed}
                  items={speedItems}
                  onValueChange={setSpeed}
                  disabled={failed}
                />
              </div>
            </div>
          </div>
        </section>
        <aside className="animation-inspector">
          {library && <div className="animation-library">{library}</div>}
          <section aria-label={t.animation.tracks} className="animation-tracks">
            <h3>{t.animation.tracks}</h3>
            <ul>
              {clip.tracks.map(({ joint, keys }) => (
                <li key={joint}>
                  <button
                    type="button"
                    className="animation-track"
                    aria-pressed={joint === selected}
                    onClick={() => setSelection(joint)}
                  >
                    <Diamond size={12} aria-hidden />
                    <span title={joint}>{joint}</span>
                    <small>{t.animation.keyCount(keys.length, t.tag)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
