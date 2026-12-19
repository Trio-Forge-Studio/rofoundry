import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { readWorkspaceValue } from "../workspaceStorage.ts";
import { canHold, defaultPushToTalkKey } from "./pushToTalkKey.ts";

export const IndicatorLook = Schema.Literals(["dashes", "dots"]);
export type IndicatorLook = typeof IndicatorLook.Type;
export const IndicatorPosition = Schema.Literals(["island", "composer"]);
export type IndicatorPosition = typeof IndicatorPosition.Type;

export const VoicePreferences = Schema.Struct({
  look: IndicatorLook,
  position: IndicatorPosition,
  cleanup: Schema.Boolean,
  /** The key the user recorded. Absent, the default applies, so a new default reaches them. */
  pushToTalkKey: Schema.optional(Schema.String),
});
export type VoicePreferences = typeof VoicePreferences.Type;

const key = "voice-preferences-v1";
export const defaultVoicePreferences: VoicePreferences = {
  look: "dashes",
  position: "island",
  cleanup: false,
};

let preferences: VoicePreferences =
  readWorkspaceValue(key, VoicePreferences) ?? defaultVoicePreferences;
const listeners = new Set<() => void>();

export function voicePreferences() {
  return preferences;
}

/** The key to hold for dictation. A saved key that can no longer be held gives the default. */
export function pushToTalkKey({ pushToTalkKey: code }: VoicePreferences = preferences) {
  return code !== undefined && canHold(code) ? code : defaultPushToTalkKey;
}

export const voicePreferencesAtom = Atom.make((get) => {
  const update = () => get.setSelf(preferences);
  listeners.add(update);
  get.addFinalizer(() => listeners.delete(update));
  return preferences;
});

export function setVoicePreferences(patch: Partial<VoicePreferences>) {
  preferences = { ...preferences, ...patch };
  window.localStorage.setItem(key, JSON.stringify(preferences));
  for (const listener of listeners) listener();
}
