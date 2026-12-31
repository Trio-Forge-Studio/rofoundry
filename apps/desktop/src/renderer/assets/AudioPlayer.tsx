import { useMessages, registry, messagesAtom } from "../i18n/runtime.ts";
import type { AssetSample } from "@rofoundry/contracts";
import { LoaderCircle, Pause, Play, Repeat, RotateCcw, Volume2, VolumeX } from "../icons.tsx";
import { cva, type VariantProps } from "class-variance-authority";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formats, kindIcons } from "./catalogModel.ts";
import { IconButton } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Slider } from "../ui/slider.tsx";
import type { AssetsApi } from "./useAssets.ts";

const playerVariants = cva(
  "@container min-w-0 rounded-2xl border border-edge bg-panel p-5.5 text-sm leading-normal text-panel-ink max-lg:p-4",
  {
    variants: {
      /** What the player leaves room for: the rest of the page, or also a list of takes. */
      fit: {
        page: "",
        window: "flex-none short:p-3.5",
        takes: "flex-none short:p-3.5 squat:py-2.5",
      },
    },
    defaultVariants: { fit: "page" },
  },
);

const timelineVariants = cva("waveform relative mx-px", {
  variants: {
    fit: {
      page: "mt-7.5 mb-5 h-[clamp(76px,14vh,128px)]",
      window: "mt-7.5 mb-5 h-[clamp(76px,14vh,128px)] short:mt-5.5 short:mb-2.5 short:h-[72px]",
      takes: "mt-6 mb-2.5 h-[clamp(56px,calc(26vh-106px),118px)]",
    },
  },
  defaultVariants: { fit: "page" },
});
type Fit = VariantProps<typeof playerVariants>["fit"];

type PlayerProps = {
  sample: Pick<AssetSample, "id" | "name" | "kind" | "generator" | "mime">;
  file: AssetsApi["file"];
  label: string;
  actions?: ReactNode;
  fit?: Fit;
  className?: string;
};

export function clock(seconds: number, precise = false, tag = registry.get(messagesAtom).tag) {
  const whole = Math.floor(seconds);
  return (
    Math.floor(whole / 60) +
    ":" +
    String(whole % 60).padStart(2, "0") +
    (precise ? (tag === "fr-FR" ? "," : ".") + (Math.floor(seconds * 10) % 10) : "")
  );
}

const bars = 180;

export function waveform(channels: readonly Float32Array[]) {
  const peaks = new Float32Array(bars);
  for (const samples of channels) {
    for (let i = 0; i < samples.length; i++) {
      const bucket = Math.floor((i * bars) / samples.length);
      peaks[bucket] = Math.max(peaks[bucket]!, Math.abs(samples[i]!));
    }
  }
  const max = Math.max(0.001, ...peaks);
  return Array.from(peaks, (peak, i) => {
    const height = Math.round((peak / max) * 46);
    return `M${i * 4 + 2} ${50 - height}v${2 * height || 0.1}`;
  }).join("");
}

async function decodeWaveform(bytes: ArrayBuffer) {
  const decoder = new OfflineAudioContext(1, 1, 22050);
  const buffer = await decoder.decodeAudioData(bytes);
  return waveform(
    Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
  );
}

export function AudioPlayer({ sample, file, label, actions, fit, className }: PlayerProps) {
  const t = useMessages();
  const Icon = kindIcons[sample.kind];
  const [loop, setLoop] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const level = muted ? 0 : Math.round(volume * 100);
  return (
    <section className={cn(playerVariants({ fit }), className)} aria-label={t.assets.audioPreview}>
      <header className="flex items-center gap-3 @max-[370px]:gap-1.5">
        <span className="grid size-10.5 place-items-center rounded-lg bg-ember/15 text-accent @max-[370px]:hidden">
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1" aria-live="polite">
          <h3 className="truncate text-base font-semibold" title={sample.name}>
            {sample.name}
          </h3>
          <p className="mt-0.5 text-xs leading-normal text-panel-soft">
            {label} · {t.assets.generators[sample.generator]} · {formats[sample.mime]}
          </p>
        </div>
        {actions}
      </header>
      <Transport
        key={sample.id}
        id={sample.id}
        file={file}
        fit={fit}
        loop={loop}
        volume={muted ? 0 : volume}
        controls={
          <>
            <IconButton
              type="button"
              tone="accent"
              size="lg"
              aria-label={t.assets.loop}
              title={t.assets.loop}
              aria-pressed={loop}
              onClick={() => setLoop(!loop)}
            >
              <Repeat size={16} />
            </IconButton>
            <div className="ml-auto flex items-center gap-1">
              <IconButton
                type="button"
                size="lg"
                aria-label={muted || !volume ? t.assets.unmute : t.assets.mute}
                title={muted || !volume ? t.assets.unmute : t.assets.mute}
                onClick={() => {
                  if (!volume) setVolume(1);
                  setMuted(!!volume && !muted);
                }}
              >
                {muted || !volume ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </IconButton>
              <Slider
                className="w-[min(96px,18cqw)] @max-[370px]:w-11.5"
                aria-label={t.assets.volume}
                value={level}
                onChange={(event) => {
                  setMuted(false);
                  setVolume(event.currentTarget.valueAsNumber / 100);
                }}
              />
            </div>
          </>
        }
      />
    </section>
  );
}

function Transport({
  id,
  file,
  volume,
  loop,
  fit,
  controls,
}: {
  id: string;
  file: AssetsApi["file"];
  volume: number;
  loop: boolean;
  fit: Fit;
  controls: ReactNode;
}) {
  const t = useMessages();
  const player = useRef<HTMLAudioElement>(null);
  const [attempt, retry] = useState(0);
  const [path, setPath] = useState("");
  const [duration, setDuration] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<"audioLoad" | "audioPlay" | "">("");
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const audio = player.current;
    if (!audio) return undefined;
    let active = true;
    let url = "";
    async function load(element: HTMLAudioElement) {
      try {
        const { data, mime } = await file(id);
        if (!active) return;
        const bytes = Uint8Array.fromBase64(data);
        url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        element.src = url;
        const shape = await decodeWaveform(bytes.buffer).catch(() => "");
        if (active) setPath(shape);
      } catch {
        if (active) setError("audioLoad");
      }
    }
    const timer = window.setTimeout(() => void load(audio), attempt ? 0 : 100);
    return () => {
      active = false;
      window.clearTimeout(timer);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, id, attempt]);

  useEffect(() => {
    if (player.current) player.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = player.current;
    if (!playing || !audio) return undefined;
    let frame = requestAnimationFrame(update);
    function update() {
      if (!audio) return;
      setElapsed(audio.currentTime);
      frame = requestAnimationFrame(update);
    }
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function toggle() {
    const audio = player.current;
    if (!audio) return;
    if (error) {
      setError("");
      setDuration(0);
      setElapsed(0);
      setPath("");
      retry(attempt + 1);
    } else if (audio.paused) {
      void audio.play().catch(() => {
        if (player.current === audio) setError("audioPlay");
      });
    } else {
      audio.pause();
    }
  }
  const precise = duration > 0 && duration < 10;
  const progress = (duration ? Math.min(1, elapsed / duration) : 0) * 100;
  const action = error ? t.assets.retry : playing ? t.assets.pause : t.assets.play;
  return (
    <>
      <audio
        ref={player}
        loop={loop}
        preload="auto"
        onDurationChange={({ currentTarget }) =>
          setDuration(Number.isFinite(currentTarget.duration) ? currentTarget.duration : 0)
        }
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setElapsed(duration)}
        onSeeked={({ currentTarget }) => setElapsed(currentTarget.currentTime)}
        onError={() => setError("audioPlay")}
      />
      <div className={timelineVariants({ fit })}>
        <svg
          className="h-[calc(100%-12px)] w-full"
          viewBox={`0 0 ${bars * 4} 100`}
          preserveAspectRatio="none"
          aria-hidden="true"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        >
          <path d={path || `M0 50H${bars * 4}`} />
          <path
            className="text-accent"
            d={path || `M0 50H${bars * 4}`}
            clipPath={`inset(0 ${100 - progress}% 0 0)`}
          />
        </svg>
        <span
          className="pointer-events-none absolute inset-y-0 left-(--progress) w-px bg-accent before:absolute before:-top-0.5 before:-left-0.75 before:size-[7px] before:rounded-full before:bg-inherit"
          style={{ "--progress": progress + "%" }}
        />
        {hover !== null && duration > 0 && (
          <span
            className="pointer-events-none absolute inset-y-0 left-(--hover) w-px bg-panel-soft"
            style={{ "--hover": hover * 100 + "%" }}
          >
            <span className="absolute -top-5.5 -translate-x-1/2 text-2xs text-panel-ink tabular-nums">
              {clock(hover * duration, precise, t.tag)}
            </span>
          </span>
        )}
        <Slider
          variant="overlay"
          aria-label={t.assets.seek}
          aria-valuetext={t.assets.position(
            clock(elapsed, precise, t.tag),
            clock(duration, precise, t.tag),
          )}
          min={0}
          max={duration}
          step={0.01}
          value={Math.min(duration, elapsed)}
          disabled={!duration}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)));
          }}
          onPointerLeave={() => setHover(null)}
          onChange={({ currentTarget }) => {
            if (player.current) player.current.currentTime = currentTarget.valueAsNumber;
            setElapsed(currentTarget.valueAsNumber);
          }}
        />
      </div>
      <div className="flex items-center gap-3 @max-[370px]:gap-1.5">
        <IconButton
          type="button"
          tone="primary"
          size="xl"
          shape="round"
          data-action="play"
          aria-label={action}
          title={action}
          onClick={toggle}
          disabled={!duration && !error}
        >
          {error ? (
            <RotateCcw size={17} />
          ) : !duration ? (
            <LoaderCircle size={17} className="animate-spin" />
          ) : playing ? (
            <Pause size={16} filled />
          ) : (
            <Play size={16} filled />
          )}
        </IconButton>
        <span className="font-medium tabular-nums">
          {clock(elapsed, precise, t.tag)}{" "}
          <span className="text-panel-soft">
            / {duration ? clock(duration, precise, t.tag) : "–:––"}
          </span>
        </span>
        {controls}
      </div>
      {error && (
        <p className="mt-2.5 text-danger" role="alert">
          {t.assets[error]}
        </p>
      )}
    </>
  );
}
