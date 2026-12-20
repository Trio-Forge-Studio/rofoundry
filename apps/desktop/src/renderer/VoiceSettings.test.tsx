import { RegistryProvider } from "@effect/atom-react";
import type { SpeechDevice, SpeechModelState } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadMessages } from "./i18n/catalog.ts";
import { messagesAtom, type Messages } from "./i18n/runtime.ts";
import { defaults, type ProviderSettings } from "./modelPreferences.ts";
import {
  defaultVoicePreferences,
  voicePreferencesAtom,
  type VoicePreferences,
} from "./speech/preferences.ts";
import { speechDevicesAtom, speechStatusAtom } from "./speech/status.ts";
import { separateCleanupModel, VoiceSettings } from "./VoiceSettings.tsx";

const providers = vi.hoisted(() => ({ settings: undefined as ProviderSettings | undefined }));

vi.mock("./providerSettings.ts", async (original) => {
  const actual = await original<typeof import("./providerSettings.ts")>();
  return { ...actual, usePreferences: () => providers.settings ?? actual.providerSettings() };
});

const model = { id: "parakeet-unified-en-0.6b", name: "Parakeet", bytes: 731_000_000 } as const;

const devices = {
  devices: [
    { id: "rtx", name: "NVIDIA GeForce RTX 3060", kind: "gpu" },
    { id: "radeon", name: "AMD Radeon Graphics", kind: "igpu" },
    { id: "cpu", name: "AMD Ryzen 9 5900HS", kind: "cpu" },
  ],
  automatic: "rtx",
} as const;

function render(
  download: SpeechModelState,
  voice: Partial<VoicePreferences> = {},
  device: SpeechDevice | null = null,
  messages?: Messages,
) {
  return renderToStaticMarkup(
    <RegistryProvider
      initialValues={[
        [speechStatusAtom, AsyncResult.success({ model, download, device })],
        [speechDevicesAtom, AsyncResult.success(devices)],
        [voicePreferencesAtom, { ...defaultVoicePreferences, ...voice }],
        ...(messages ? [[messagesAtom, messages] as const] : []),
      ]}
    >
      <VoiceSettings openProviders={() => undefined} />
    </RegistryProvider>,
  ).replaceAll("<!-- -->", "");
}

function announced(download: SpeechModelState) {
  return (
    [...render(download).matchAll(/role="(?:status|alert)"[^>]*>([\s\S]*?)<\/(?:p|span)>/g)]
      .map(([, text = ""]) => text.replace(/<[^>]+>/g, "").trim())
      // The key recorder's status is silent until it records.
      .filter((text) => text !== "")
  );
}

const downloading = (received: number): SpeechModelState => ({
  state: "downloading",
  received,
  total: 731_000_000,
});

it("announces the start, failure and finish of a download, not each step of its progress", () => {
  expect(announced(downloading(10_000_000))).toEqual(["Downloading."]);
  expect(announced(downloading(500_000_000))).toEqual(["Downloading."]);
  expect(announced({ state: "ready" })).toEqual(["Ready."]);
  expect(announced({ state: "failed", message: "The network dropped." })).toEqual([
    "The download failed. The network dropped.",
  ]);
  expect(announced({ state: "missing" })).toEqual(["Not downloaded."]);
});

it("shows the progress in the progress bar and in the text beside it", () => {
  const html = render(downloading(500_000_000));
  expect(html).toContain('aria-valuenow="500000000"');
  expect(html).toContain("500 of 731 MB.");
});

const claude = {
  ...defaults,
  models: [
    { id: "claude-sonnet-4-5", name: "Sonnet 4.5" },
    { id: "claude-haiku-4-5", name: "Haiku 4.5" },
  ],
};

function settings(patch: Partial<ProviderSettings> = {}): ProviderSettings {
  return { codex: defaults, claude, ...patch };
}

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

function control(html: string, label: string) {
  const tag = html.match(new RegExp(`<[^>]*aria-label="${label}"[^>]*>`))?.[0];
  if (!tag) throw new Error(`No control is labelled ${label}.`);
  return tag;
}

const checked = (html: string, label: string) => /aria-checked="true"/.test(control(html, label));
const disabled = (html: string, label: string) => /\bdisabled=""/.test(control(html, label));
const pressed = (html: string, group: string) =>
  [
    ...(html.match(new RegExp(`aria-label="${group}"[\\s\\S]*?</div>`))?.[0] ?? "").matchAll(
      /aria-pressed="true"[^>]*>([^<]*)</g,
    ),
  ].map(([, name]) => name);

describe("Cleanup", () => {
  beforeEach(() => {
    providers.settings = settings();
  });

  it("is off by default, says what leaves the computer and disables the model row", () => {
    const html = render({ state: "ready" });
    expect(checked(html, "Clean up transcripts")).toBe(false);
    expect(text(html)).toContain(
      "The model receives your transcript, text around the cursor and dictionary. Audio stays on this device.",
    );
    expect(disabled(html, "Use a separate cleanup model")).toBe(true);
  });

  it("follows the text model by default and names it", () => {
    providers.settings = settings({
      textModel: { provider: "claude", model: "claude-sonnet-4-5" },
    });
    const html = render({ state: "ready" }, { cleanup: true });
    expect(checked(html, "Clean up transcripts")).toBe(true);
    expect(text(html)).toContain("Using Claude Code · Sonnet 4.5.");
    expect(checked(html, "Use a separate cleanup model")).toBe(false);
    expect(disabled(html, "Use a separate cleanup model")).toBe(false);
    expect(html).not.toContain('aria-label="Cleanup model"');
  });

  it("says when no text model is set and links to Providers", () => {
    expect(text(render({ state: "ready" }))).not.toContain("Choose one in Providers");
    const html = render({ state: "ready" }, { cleanup: true });
    expect(text(html)).toContain("No text model is set.");
    expect(html).toMatch(/<button[^>]*>Choose one in Providers<\/button>/);
  });

  it("shows its own model picker when a separate cleanup model is chosen", () => {
    providers.settings = settings({
      textModel: { provider: "claude", model: "claude-sonnet-4-5" },
      cleanupModel: { provider: "claude", model: "claude-haiku-4-5" },
    });
    const html = render({ state: "ready" }, { cleanup: true });
    expect(checked(html, "Use a separate cleanup model")).toBe(true);
    expect(control(html, "Cleanup model")).toContain('title="Claude Code · Haiku 4.5"');
    expect(disabled(html, "Cleanup model")).toBe(false);
  });

  const measured = {
    ...defaults,
    models: [
      { id: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low", "medium", "high"] as const },
      { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] as const },
    ],
  };
  const terra = {
    ...defaults,
    models: [{ id: "gpt-6.1-terra", name: "GPT-6.1-Terra", efforts: ["low", "medium"] as const }],
  };

  it("preselects the best measured cleanup model the catalog has", () => {
    const opus = { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium"] as const };
    const withOpus = { ...measured, models: [...measured.models, opus] };
    expect(separateCleanupModel(true, settings({ claude: withOpus, codex: terra }))).toEqual({
      provider: "claude",
      model: "claude-opus-5-5",
      effort: "low",
    });
    expect(separateCleanupModel(true, settings({ claude: measured, codex: terra }))).toEqual({
      provider: "claude",
      model: "claude-sonnet-5-5",
      effort: "medium",
    });
    expect(
      separateCleanupModel(
        true,
        settings({ claude: { ...measured, hidden: ["claude-sonnet-5-5"] }, codex: terra }),
      ),
    ).toEqual({ provider: "codex", model: "gpt-6.1-terra", effort: "low" });
    expect(
      separateCleanupModel(
        true,
        settings({ claude: { ...measured, enabled: false }, codex: terra }),
      ),
    ).toEqual({ provider: "codex", model: "gpt-6.1-terra", effort: "low" });
    expect(separateCleanupModel(false, settings({ claude: measured }))).toBeUndefined();
  });

  it("skips a measured model whose catalog lacks the measured effort", () => {
    const highOnly = {
      ...defaults,
      models: [{ id: "gpt-6.1-terra", name: "GPT-6.1-Terra", efforts: ["high"] as const }],
    };
    const textModel = { provider: "claude", model: "claude-haiku-4-5" } as const;
    expect(separateCleanupModel(true, settings({ codex: highOnly, textModel }))).toEqual(textModel);
    expect(
      separateCleanupModel(true, settings({ codex: { ...highOnly, models: terra.models } })),
    ).toEqual({ provider: "codex", model: "gpt-6.1-terra", effort: "low" });
  });

  it("falls back to the text model when the catalog has no measured model", () => {
    const textModel = { provider: "claude", model: "claude-sonnet-4-5" } as const;
    expect(separateCleanupModel(true, settings({ textModel }))).toEqual(textModel);
    expect(separateCleanupModel(true, settings())).toBeUndefined();
  });

  it("names the suggested model in the cleanup model row until it is used", () => {
    providers.settings = settings({
      claude: measured,
      textModel: { provider: "claude", model: "claude-haiku-5-5" },
    });
    expect(text(render({ state: "ready" }, { cleanup: true }))).toContain(
      "Suggested: Claude Code · Sonnet 5.5, medium effort.",
    );
    providers.settings = settings({
      claude: measured,
      textModel: { provider: "claude", model: "claude-haiku-5-5" },
      cleanupModel: { provider: "claude", model: "claude-sonnet-5-5", effort: "medium" },
    });
    expect(text(render({ state: "ready" }, { cleanup: true }))).not.toContain("Suggested:");
    providers.settings = settings({
      textModel: { provider: "claude", model: "claude-sonnet-4-5" },
    });
    expect(text(render({ state: "ready" }, { cleanup: true }))).not.toContain("Suggested:");
  });

  it("keeps the separate model but disables its picker while cleanup is off", () => {
    providers.settings = settings({
      cleanupModel: { provider: "claude", model: "claude-haiku-4-5" },
    });
    const html = render({ state: "ready" });
    expect(disabled(html, "Cleanup model")).toBe(true);
    expect(disabled(html, "Use a separate cleanup model")).toBe(true);
  });
});

describe("Indicator", () => {
  it("shows dashes in the island by default", () => {
    const html = render({ state: "ready" });
    expect(pressed(html, "Indicator style")).toEqual(["Dashes"]);
    expect(pressed(html, "Indicator position")).toEqual(["Island"]);
  });

  it("shows the saved style and position", () => {
    const html = render({ state: "ready" }, { look: "dots", position: "composer" });
    expect(pressed(html, "Indicator style")).toEqual(["Dot scope"]);
    expect(pressed(html, "Indicator position")).toEqual(["Composer"]);
  });
});

describe("Hold to talk", () => {
  const recorder = (html: string) =>
    html.match(/<button[^>]*aria-label="Hold to talk, ([^"]*)"[\s\S]*?<\/button>/);

  it("shows Right Ctrl until a key is recorded, with no way back to offer", () => {
    const html = render({ state: "ready" });
    expect(recorder(html)?.[1]).toBe("Right Ctrl");
    expect(recorder(html)?.[0]).toContain("<kbd");
    expect(disabled(html, "Reset to default")).toBe(true);
  });

  it("shows the recorded key and offers the way back to the default", () => {
    const html = render({ state: "ready" }, { pushToTalkKey: "F8" });
    expect(recorder(html)?.[1]).toBe("F8");
    expect(disabled(html, "Reset to default")).toBe(false);
  });

  it("names the row and the key in French", async () => {
    const html = render({ state: "ready" }, {}, null, await loadMessages("fr"));
    expect(html).toContain('aria-label="Maintenir pour parler, Ctrl droite"');
    expect(html).toContain(">Ctrl droite</kbd>");
    expect(disabled(html, "Rétablir la valeur par défaut")).toBe(true);
  });
});

describe("Device", () => {
  const selected = (html: string) => text(html.slice(html.indexOf('aria-label="Device"')));

  it("names the chosen device in the select and its kind beside it", () => {
    const html = render({ state: "ready" });
    expect(control(html, "Device")).toBeDefined();
    expect(selected(html)).toMatch(/^[^<]*?NVIDIA GeForce RTX 3060/);
    expect(text(html)).toContain("Dedicated graphics card");
    expect(checked(html, "Keep the microphone open")).toBe(false);

    const chosen = render({ state: "ready" }, { compute: "radeon", keepMicrophoneOpen: true });
    expect(selected(chosen)).toMatch(/^[^<]*?AMD Radeon Graphics/);
    expect(text(chosen)).toContain("Integrated graphics");
    expect(checked(chosen, "Keep the microphone open")).toBe(true);
  });

  it("picks the automatic device for a choice that is gone", () => {
    expect(selected(render({ state: "ready" }, { compute: "unplugged" }))).toMatch(
      /^[^<]*?NVIDIA GeForce RTX 3060/,
    );
  });

  it("waits for the model, so opening Settings downloads no speech runtime", () => {
    for (const download of [
      { state: "missing" },
      { state: "downloading", received: 1, total: 2 },
    ] as const)
      expect(render(download)).not.toContain('aria-label="Device"');
  });

  it("says so when the model fell back to the CPU", () => {
    const html = render({ state: "ready" }, {}, { name: "AMD Ryzen 9 5900HS", kind: "cpu" });
    expect(text(html)).toContain("Runs on the CPU.");
    expect(text(html)).not.toContain("Dedicated graphics card");
  });
});
