import { RegistryProvider } from "@effect/atom-react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { defaultVoicePreferences, voicePreferencesAtom } from "../speech/preferences.ts";
import { KeyboardSettings } from "./KeyboardSettings.tsx";

vi.mock("./store.ts", () => ({
  isMac: false,
  useOverrides: () => ({ "view.map": [{ key: "ctrl+k" }], "view.game": [{ key: "f8" }] }),
  useKeybindingsSaveError: () => true,
}));
it("shows conflicting custom shortcuts, unassigned commands and storage failures", () => {
  const html = renderToStaticMarkup(<KeyboardSettings />);
  expect(html).toContain("Also bound to: Command Palette: Toggle");
  expect(html).toContain("Also bound to: View: Map");
  expect(html).toContain("View: Threads, Unassigned");
  expect(html).toContain(">Custom<");
  expect(html).toContain("Shortcut changes apply only to this session.");
});

it("warns when a shortcut is the dictation key alone", () => {
  const render = (pushToTalkKey?: string) =>
    renderToStaticMarkup(
      <RegistryProvider
        initialValues={[[voicePreferencesAtom, { ...defaultVoicePreferences, pushToTalkKey }]]}
      >
        <KeyboardSettings />
      </RegistryProvider>,
    );
  expect(render("F8")).toContain("Also bound to: Dictation: Hold to talk");
  expect(render("F9")).not.toContain("Dictation: Hold to talk");
  expect(render()).not.toContain("Dictation: Hold to talk");
});
