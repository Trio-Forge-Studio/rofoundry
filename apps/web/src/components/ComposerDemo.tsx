import {
  ArrowUpIcon,
  AudioLinesIcon,
  ChevronUpIcon,
  KeyboardIcon,
  LoaderCircleIcon,
  LockIcon,
  MicIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import claude from "../../../desktop/src/renderer/assets/claude.svg";
import { Ink, Scope } from "../../../desktop/src/renderer/speech/scope.ts";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { useHydrated, usePageHidden, useReducedMotion } from "@/hooks/media";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

const LETTER_MS = 72;
const WORD_MS = 410;
const UNCONFIRMED_WORDS = 2;

/** When each phase starts: typing `prefix` letter by letter, then dictating the rest word by word. */
function timeline(prefix: string, request: string) {
  const words = request.slice(prefix.length).trim().replace(/\.$/, "").split(" ");
  const listenAt = prefix.length * LETTER_MS + 350;
  const processAt = listenAt + (words.length + 1) * WORD_MS;
  return { prefix, request, words, listenAt, processAt, finishAt: processAt + 800 };
}
type Timeline = ReturnType<typeof timeline>;

type Phase = "typing" | "listening" | "processing" | "ready";

const phaseAt = (elapsed: number, at: Timeline): Phase =>
  elapsed >= at.finishAt
    ? "ready"
    : elapsed < at.listenAt
      ? "typing"
      : elapsed >= at.processAt
        ? "processing"
        : "listening";

function draftAt(elapsed: number, phase: Phase, still: boolean, at: Timeline, listening: string) {
  if (still || phase === "ready") return { text: at.request, preview: "" };
  if (phase === "typing") {
    return { text: at.prefix.slice(0, Math.floor(elapsed / LETTER_MS) + 1), preview: "" };
  }
  const count = Math.min(at.words.length, Math.floor((elapsed - at.listenAt) / WORD_MS));
  const confirmed = Math.max(0, count - UNCONFIRMED_WORDS);
  return {
    text: [at.prefix, ...at.words.slice(0, confirmed)].join(" "),
    preview: " " + (count ? at.words.slice(confirmed, count).join(" ") : listening),
  };
}

// `request` is the text the take plays, so a new language starts a new take.
type Clock = { elapsed: number; dt: number; take: number; still: boolean; request: string };

function syntheticVoiceLevel(elapsed: number, at: Timeline) {
  const beat = ((elapsed - at.listenAt) / WORD_MS) * Math.PI;
  return 0.13 + 0.52 * Math.abs(Math.sin(beat) * Math.cos(beat * 1.65));
}

function scopePainter(plate: HTMLElement, canvas: HTMLCanvasElement) {
  const scope = new Scope();
  const ink = new Ink(() => getComputedStyle(plate).color);
  const context = canvas.getContext("2d")!;
  const pitchX = (canvas.width * 0.84) / (scope.columns - 1);
  const pitchY = (canvas.height * 0.72) / (scope.rows - 1);
  let take = -1;
  let shown: Phase | undefined;
  return (clock: Clock, phase: Phase, at: Timeline) => {
    if (clock.take !== take) {
      take = clock.take;
      scope.reset();
      if (clock.still) {
        scope.step(0.6, 0.25);
        scope.step(0.45, 0.25);
      }
    }
    if (phase !== shown) {
      shown = phase;
      scope.setMode(phase === "processing" ? "processing" : "listening");
      ink.stale(performance.now());
    }
    if (phase === "typing" || phase === "ready") return;
    scope.step(syntheticVoiceLevel(clock.elapsed, at), clock.dt);
    plate.style.setProperty("--glow", scope.glow.toFixed(2));
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = ink.read(performance.now());
    for (let i = 0; i < scope.columns; i += 2) {
      const offset = i * scope.rows;
      const column = scope.fresh.subarray(offset, offset + scope.rows);
      const first = column.findIndex((value) => value > 0.3);
      const last = column.findLastIndex((value) => value > 0.3);
      const top = first < 0 ? (scope.rows - 1) / 2 : first;
      const width = pitchX * 0.95;
      const height = Math.max(width, (last - first + 0.8) * pitchY);
      const x = canvas.width * 0.08 + i * pitchX - width / 2;
      const y = canvas.height * 0.14 + (top - 0.4) * pitchY;
      context.globalAlpha =
        0.3 + 0.7 * Math.max(...scope.dots.subarray(offset, offset + scope.rows));
      context.beginPath();
      context.roundRect(x, y, width, height, width / 2);
      context.fill();
    }
  };
}

const PLAYBACK = {
  replay: RotateCcwIcon,
  resume: PlayIcon,
  pause: PauseIcon,
};

// Over the bridge picture, so the controls carry a shadow.
const control =
  "font-[550] text-[0.8125rem] leading-[normal] text-[#e1d8d2] [text-shadow:0_1px_5px_#000] hover:text-foreground";

/** A replay of the desktop composer: the request is typed, then dictated. */
export function ComposerDemo() {
  const t = useMessages().demos.composer;
  const at = useMemo(() => timeline(t.prefix, t.request), [t]);
  const still = useReducedMotion();
  const pageHidden = usePageHidden();
  const hydrated = useHydrated();
  const [visible, setVisible] = useState(false);
  const [clock, setClock] = useState<Clock>({
    elapsed: 0,
    dt: 0,
    take: 0,
    still: false,
    request: at.request,
  });
  const [paused, setPaused] = useState(false);
  const composer = useRef<HTMLDivElement>(null);
  const plate = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const paint = useRef<ReturnType<typeof scopePainter>>(null);

  const start = (from: number) => {
    setClock((current) => ({
      elapsed: from,
      dt: 0,
      take: current.take + 1,
      still,
      request: at.request,
    }));
    setPaused(false);
  };
  if (clock.still !== still || clock.request !== at.request) start(still ? at.listenAt : 0);

  const phase = phaseAt(clock.elapsed, at);
  const done = phase === "ready";
  const typing = phase === "typing";
  const processing = phase === "processing";
  const hearing = hydrated && (phase === "listening" || processing);
  const running = hydrated && visible && !pageHidden && !paused && !done && !still;
  const { text, preview } = draftAt(clock.elapsed, phase, still, at, t.listening);

  useEffect(() => {
    paint.current = scopePainter(plate.current!, canvas.current!);
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(!!entry && entry.intersectionRatio >= 0.7),
      { threshold: 0.7 },
    );
    observer.observe(composer.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => paint.current!(clock, phase, at), [clock, phase, at]);

  useEffect(() => {
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      setClock((current) => ({ ...current, elapsed: current.elapsed + dt, dt: dt / 1000 }));
      frame = requestAnimationFrame(tick);
    };
    if (running) frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  const playback = done ? "replay" : paused ? "resume" : "pause";
  const PlaybackIcon = PLAYBACK[playback];

  return (
    <figure
      aria-label={t.label}
      data-phase={hydrated ? phase : undefined}
      className={cn(
        "@container mt-[clamp(1.5rem,4svh,2.25rem)] w-[min(100%,31rem)] rounded-[1.1rem] bg-[#100e0ded] shadow-[0_8px_26px_#0005]",
        // The voice plate reads the desktop app's colour names.
        "[--color-canvas:#080808] [--color-edge:#35322f] [--color-ember:var(--primary)] [--color-ink:#fff]",
      )}
    >
      <div
        ref={composer}
        data-slot="composer"
        className="relative rounded-[1.1rem] border border-[#bd7045] bg-(--color-canvas) px-2.5 pt-4 pb-2.5 shadow-[0_0_0_2px_#ff8a4c12] @max-[23rem]:px-2 @max-[23rem]:pt-3.5 @max-[23rem]:pb-2"
        {...(hydrated && { role: "img", "aria-label": t.example(at.request) })}
      >
        <div
          ref={plate}
          className="voice-plate"
          data-position="island"
          data-leaving={!hydrated || typing || done ? "" : undefined}
          data-mode={hydrated ? (processing ? "processing" : "listening") : undefined}
          aria-hidden="true"
        >
          <canvas ref={canvas} width="440" height="80"></canvas>
        </div>
        <div
          className={cn(
            "min-h-[3em] px-1.5 text-[0.9375rem]/normal",
            hydrated &&
              typing &&
              "after:inline-block after:h-[1.15em] after:border-l-[1.5px] after:border-primary after:align-[-0.15em] after:content-['']",
          )}
        >
          {hydrated ? (
            <>
              {text}
              <span className="text-[#b7b6b5]">{preview}</span>
            </>
          ) : (
            <>
              <span>{at.prefix}</span>
              {at.request.slice(at.prefix.length)}
            </>
          )}
        </div>
        <div
          aria-hidden="true"
          className="mt-2 flex items-center gap-[0.425rem] pl-1.5 text-[0.8125rem] whitespace-nowrap text-[#b8b8b8] @max-[27rem]:gap-[0.3rem] @max-[27rem]:text-[0.75rem] @max-[23rem]:mt-1 @max-[23rem]:pl-0 [&_svg]:shrink-0 [&>span]:flex [&>span]:items-center [&>span]:gap-[0.425rem] @max-[27rem]:[&>span]:gap-[0.3rem]"
        >
          <span className="text-foreground">
            <img className="size-4" src={claude} alt="" />
            Opus 5.5
          </span>
          <span>
            <svg
              className="w-5 @max-[18rem]:hidden"
              viewBox="0 0 20 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M1 12v-2" />
              <path opacity=".36" d="M5.5 12V8M10 12V6M14.5 12V4M19 12V2" />
            </svg>
            {t.effort}
          </span>
          <ChevronUpIcon className="size-[0.8125rem] @max-[18rem]:hidden" />
          <span className="ml-3.5 @max-[27rem]:ml-1">
            <LockIcon className="size-[1.2em] text-[#10b797]" />
            <span className="@max-[23rem]:hidden">{t.mode}</span>
            <ChevronUpIcon className="size-[0.8125rem] @max-[27rem]:hidden" />
          </span>
          <span
            className={cn(
              "ml-auto size-8 justify-center rounded-full",
              hearing && "bg-primary/14 text-primary",
            )}
          >
            {processing ? (
              <LoaderCircleIcon
                className="size-[1.0625rem]"
                style={
                  still
                    ? undefined
                    : { transform: `rotate(${(clock.elapsed - at.processAt) * 0.45}deg)` }
                }
              />
            ) : (
              <MicIcon className="size-[1.0625rem]" />
            )}
          </span>
          <span className="size-8 justify-center rounded-full bg-primary text-primary-foreground">
            <ArrowUpIcon className="size-[1.1875rem]" strokeWidth={2.25} />
          </span>
        </div>
      </div>
      <figcaption
        hidden={!hydrated}
        className="flex items-center gap-[1.15rem] px-4 @max-[23rem]:gap-3.5 @max-[18rem]:gap-2.5 @max-[18rem]:px-2.5"
      >
        <Toggle
          className={control}
          aria-label={t.showTyping}
          pressed={typing}
          onPressedChange={() => start(0)}
        >
          <KeyboardIcon />
          {t.typing}
        </Toggle>
        <Toggle
          className={control}
          aria-label={t.showVoice}
          pressed={!typing && !done}
          onPressedChange={() => start(at.listenAt)}
        >
          <AudioLinesIcon />
          {t.voice}
        </Toggle>
        <Button
          variant="link"
          size="inline"
          className={cn(control, "ml-auto gap-[0.425rem]")}
          hidden={still}
          onClick={() => (done ? start(0) : setPaused(!paused))}
        >
          <PlaybackIcon />
          {t[playback]}
        </Button>
      </figcaption>
    </figure>
  );
}
