import { useMessages, type Messages } from "./i18n/runtime.ts";
import { useAtomValue } from "@effect/atom-react";
import { LoaderCircle, Mic } from "./icons.tsx";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { DraftKey } from "./drafts.ts";
import {
  composerPhase,
  dictationAtom,
  dictationControlAtom,
  type ComposerPhase,
  type DictationView,
} from "./speech/dictation.ts";
import { pushToTalkKey, voicePreferencesAtom } from "./speech/preferences.ts";
import { pushToTalkKeyName } from "./speech/pushToTalkKey.ts";
import { AutoLevel, Ink, Scope, type ScopeMode } from "./speech/scope.ts";
import { Elapsed, type PillFace } from "./StatusPill.tsx";
import { IconButton } from "./ui/button.tsx";
import { Hint } from "./ui/tooltip.tsx";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)");
// One speaker dictates at a time, so every composer learns the same microphone level.
const speaker = new AutoLevel();

export function indicatorMode(view: DictationView, target: DraftKey): ScopeMode | null {
  const phase = composerPhase(view, target);
  if (phase === "idle") return null;
  return phase === "starting" || phase === "recording" ? "listening" : "processing";
}

function paint(
  context: CanvasRenderingContext2D,
  scope: Scope,
  color: string,
  width: number,
  height: number,
) {
  const { columns, rows, dots, fresh } = scope;
  context.clearRect(0, 0, width, height);
  context.fillStyle = color;
  const pitchX = (width * 0.84) / (columns - 1);
  const pitchY = (height * 0.72) / (rows - 1);
  const left = (width - pitchX * (columns - 1)) / 2;
  const top = (height - pitchY * (rows - 1)) / 2;
  const dash = pitchX * 0.95;
  for (let i = 0; i < columns; i += 2) {
    let first = -1;
    let last = -1;
    let peak = 0;
    for (let r = 0; r < rows; r++) {
      if (fresh[i * rows + r]! > 0.3) {
        if (first < 0) first = r;
        last = r;
      }
      peak = Math.max(peak, dots[i * rows + r]!);
    }
    if (first < 0) first = last = (rows - 1) / 2;
    const y = top + first * pitchY - pitchY * 0.4;
    const length = Math.max(dash, (last - first + 0.8) * pitchY);
    context.globalAlpha = 0.3 + 0.7 * Math.min(1, peak);
    context.beginPath();
    context.roundRect(left + i * pitchX - dash / 2, y, dash, length, dash / 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

/**
 * The voice as dashes, from Hex's dot scope: ember while it listens, grey with bands sweeping
 * through while the text is finished.
 */
function VoiceScope({ mode }: { mode: ScopeMode }) {
  const dictation = useAtomValue(dictationControlAtom);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(mode);
  useLayoutEffect(() => {
    live.current = mode;
  }, [mode]);

  useEffect(() => {
    const surface = canvas.current;
    const element = surface?.parentElement;
    const context = surface?.getContext("2d");
    if (!surface || !element || !context) return undefined;
    const scope = new Scope({}, speaker);
    const ink = new Ink(() => getComputedStyle(element).color);
    const restyled = () => ink.stale(performance.now());
    const theme = new MutationObserver(restyled);
    theme.observe(document.documentElement, { attributes: true });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", restyled);
    const motion = reducedMotion();
    const still = () => scope.setStill(motion.matches);
    still();
    motion.addEventListener("change", still);
    let size = { width: 0, height: 0 };
    const sizes = new ResizeObserver(([entry]) => {
      if (entry) size = entry.contentRect;
    });
    sizes.observe(surface);
    let frame = 0;
    let last = performance.now();
    let drawn = live.current;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (live.current !== drawn) ink.stale(now);
      drawn = live.current;
      scope.setMode(drawn);
      scope.step(dictation.level(), (now - last) / 1000);
      last = now;
      const scale = Math.max(2, window.devicePixelRatio || 1);
      const width = Math.round(size.width * scale);
      const height = Math.round(size.height * scale);
      if (!width || !height) return;
      if (surface.width !== width || surface.height !== height) {
        surface.width = width;
        surface.height = height;
      }
      paint(context, scope, ink.read(now), width, height);
    };
    let running = false;
    const run = (visible: boolean) => {
      if (visible === running) return;
      running = visible;
      cancelAnimationFrame(frame);
      last = performance.now();
      if (visible) frame = requestAnimationFrame(draw);
    };
    const sight = new IntersectionObserver(([entry]) => run(!!entry?.isIntersecting));
    sight.observe(element);
    run(true);
    return () => {
      run(false);
      sight.disconnect();
      sizes.disconnect();
      theme.disconnect();
      scheme.removeEventListener("change", restyled);
      motion.removeEventListener("change", still);
    };
  }, [dictation]);

  return (
    <span
      className="relative -mx-1 block h-6 w-[118px] text-ember duration-200 data-[mode=processing]:text-panel-ink/70 motion-safe:transition-colors"
      data-mode={mode}
      aria-hidden="true"
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </span>
  );
}

/** Shows in the pill that this composer dictates. */
export function useVoiceFace(draftKey: DraftKey): PillFace | undefined {
  const mode = useAtomValue(dictationAtom, (view) => indicatorMode(view, draftKey));
  const since = useAtomValue(
    dictationAtom,
    (view) =>
      view.jobs.find(({ target, phase }) => target === draftKey && phase === "recording")?.since,
  );
  return mode
    ? {
        kind: "voice",
        key: "voice",
        icon: <VoiceScope mode={mode} />,
        meta: since !== undefined && <Elapsed since={performance.timeOrigin + since} />,
      }
    : undefined;
}

/** What a click on the mic does now, for the tooltip and for assistive technology. */
function micAction(t: Messages["appearance"], phase: ComposerPhase, cleanup: boolean) {
  if (phase === "starting" || phase === "recording") return t.stop;
  if (phase === "cleaning" || (phase === "finishing" && cleanup)) return t.raw;
  if (phase === "finishing") return t.transcribing;
  return null;
}

/**
 * The composer's mic: one toggle button that keeps its name and focus. During cleanup a click
 * inserts the text as heard.
 */
export function DictationButton({ draftKey, disabled }: { draftKey: DraftKey; disabled: boolean }) {
  const t = useMessages().appearance;
  const dictation = useAtomValue(dictationControlAtom);
  const phase = useAtomValue(dictationAtom, (view) => composerPhase(view, draftKey));
  const cleanup = useAtomValue(voicePreferencesAtom, (preferences) => preferences.cleanup);
  const key = useAtomValue(voicePreferencesAtom, pushToTalkKey);
  const active = phase !== "idle";
  const action = micAction(t, phase, cleanup);
  const processing = phase === "finishing" || phase === "cleaning";
  return (
    <Hint side="top" label={action ?? t.dictateHint(pushToTalkKeyName(key, t))}>
      <IconButton
        type="button"
        tone="soft"
        size="lg"
        shape="round"
        className="chat-compact:size-7.5"
        data-phase={phase}
        aria-label={t.dictate}
        aria-pressed={active}
        aria-description={action ?? undefined}
        disabled={disabled && !active}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => dictation.toggle(draftKey)}
      >
        {processing ? (
          <LoaderCircle size={17} className="motion-safe:animate-spin" />
        ) : (
          <Mic size={17} />
        )}
      </IconButton>
    </Hint>
  );
}
