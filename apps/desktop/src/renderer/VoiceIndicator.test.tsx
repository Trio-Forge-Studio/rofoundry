import { RegistryProvider } from "@effect/atom-react";
import { DictationId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DraftKey } from "./drafts.ts";
import {
  dictationAtom,
  dictationControlAtom,
  Dictation,
  type DictationDriver,
  type DictationView,
} from "./speech/dictation.ts";
import {
  defaultVoicePreferences,
  setVoicePreferences,
  type VoicePreferences,
} from "./speech/preferences.ts";
import { StatusPill } from "./StatusPill.tsx";
import { DictationButton, indicatorMode, useVoiceFace } from "./VoiceIndicator.tsx";

const mine: DraftKey = "draft:mine";
const other: DraftKey = "draft:other";
const preview = { committed: "", tentative: "" };
const view = (
  phase: "starting" | "recording" | "finishing" | "cleaning",
  target: DraftKey = mine,
): DictationView => ({
  jobs: [
    { id: DictationId.make(crypto.randomUUID()), phase, target, preview, since: performance.now() },
  ],
  failure: null,
});
const idle: DictationView = { jobs: [], failure: null };
const driver: DictationDriver = {
  now: () => 0,
  every: () => () => undefined,
  delay: () => Promise.resolve(),
  dictate: () => Stream.empty,
  send: () => Effect.void,
  finish: () => Effect.void,
  warm: Effect.void,
  prepare: () => Promise.resolve(),
  capture: () => Promise.reject(new Error("No microphone in a test.")),
  model: () => "ready",
  keep: () => undefined,
  words: () => [],
  cleaner: () => "off",
  clean: () => Effect.succeed(""),
};

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: { setItem: (key: string, value: string) => storage.set(key, value) },
  });
  setVoicePreferences(defaultVoicePreferences);
});

function render(dictation: DictationView, node: React.ReactNode) {
  const control = new Dictation(driver, () => undefined);
  return renderToStaticMarkup(
    <RegistryProvider
      initialValues={[
        [dictationAtom, dictation],
        [dictationControlAtom, control],
      ]}
    >
      {node}
    </RegistryProvider>,
  );
}

describe("indicatorMode", () => {
  it("listens while its composer records, though an earlier text still cleans", () => {
    const both: DictationView = {
      jobs: [...view("cleaning").jobs, ...view("recording").jobs],
      failure: null,
    };
    expect(indicatorMode(both, mine)).toBe("listening");
  });

  it("listens while the microphone starts and records, and processes after", () => {
    expect(indicatorMode(idle, mine)).toBeNull();
    expect(indicatorMode(view("starting"), mine)).toBe("listening");
    expect(indicatorMode(view("recording"), mine)).toBe("listening");
    expect(indicatorMode(view("finishing"), mine)).toBe("processing");
    expect(indicatorMode(view("cleaning"), mine)).toBe("processing");
  });
});

function Pill() {
  return <StatusPill faces={[useVoiceFace(mine)]} />;
}

describe("useVoiceFace", () => {
  it("shows the voice, with a time only while the microphone records", () => {
    const recording = render(view("recording"), <Pill />);
    expect(recording).toContain('data-mode="listening"');
    expect(recording).toContain("0s");
    const finishing = render(view("finishing"), <Pill />);
    expect(finishing).toContain('data-mode="processing"');
    expect(finishing).not.toContain("0s");
  });

  it("stays quiet when nothing or another composer dictates", () => {
    expect(render(idle, <Pill />)).not.toContain("<canvas");
    expect(render(view("recording", other), <Pill />)).not.toContain("<canvas");
  });
});

describe("DictationButton", () => {
  const button = (dictation: DictationView, preferences: Partial<VoicePreferences> = {}) => {
    setVoicePreferences(preferences);
    const html = render(dictation, <DictationButton draftKey={mine} disabled={false} />);
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(1);
    return buttons[0]!;
  };

  it("stays one Dictate toggle button that says what a click does", () => {
    const rest = button(idle);
    expect(rest).toContain('aria-label="Dictate"');
    expect(rest).toContain('aria-pressed="false"');
    const recording = button(view("recording"));
    expect(recording).toContain('aria-label="Dictate"');
    expect(recording).toContain('aria-pressed="true"');
    expect(recording).toContain('aria-description="Stop dictation"');
  });

  it("offers to insert the text without cleanup while it cleans", () => {
    const cleaning = button(view("cleaning"), { cleanup: true });
    expect(cleaning).toContain('aria-pressed="true"');
    expect(cleaning).toContain('aria-description="Insert without cleanup"');
    expect(button(view("finishing"), { cleanup: true })).toContain(
      'aria-description="Insert without cleanup"',
    );
    expect(button(view("finishing"), { cleanup: false })).toContain(
      'aria-description="Transcribing"',
    );
  });

  it("stays idle in a composer whose neighbour dictates", () => {
    expect(button(view("recording", other))).toContain('aria-pressed="false"');
  });
});
