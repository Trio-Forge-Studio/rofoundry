import type { Messages } from "../i18n/runtime.ts";
import type { Shortcut } from "../keybindings/rules.ts";

/** A `KeyboardEvent.code`: the physical key, so the left and right keys differ on every layout. */
export const defaultPushToTalkKey = "ControlRight";

const modifier = /^(Control|Alt|Shift)(Left|Right)$/;
const functionKey = /^F([1-9]|1\d|2[0-4])$/;

export const isModifier = (code: string) => modifier.test(code);

/** A key to hold neither types nor edits text when pressed alone. */
export const canHold = (code: string) => modifier.test(code) || functionKey.test(code);

export function pushToTalkKeyName(code: string, t: Messages["appearance"]) {
  const names: Readonly<Record<string, string>> = t.holdKeys;
  return names[code] ?? code;
}

/** Whether a command's shortcut is this key pressed alone, which only a function key can be. */
export function isKeyAlone(shortcut: Shortcut, code: string) {
  return (
    !shortcut.ctrl &&
    !shortcut.alt &&
    !shortcut.shift &&
    !shortcut.meta &&
    shortcut.key === code.toLowerCase()
  );
}
