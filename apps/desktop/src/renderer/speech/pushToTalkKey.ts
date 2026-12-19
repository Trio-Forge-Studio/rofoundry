import type { Messages } from "../i18n/runtime.ts";
import type { CommandId } from "../keybindings/commands.ts";
import type { ResolvedRule, Shortcut } from "../keybindings/rules.ts";

/** A `KeyboardEvent.code`: the physical key, so the left and right keys differ on every layout. */
export const defaultPushToTalkKey = "ControlRight";

// Not Shift: it types capitals, Shift+Enter is a new line in the composer, and Windows offers
// Filter Keys once Right Shift is held for 8 seconds.
const modifier = /^(Control|Alt)(Left|Right)$/;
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

export type Recorded =
  | { readonly key: string }
  | { readonly taken: readonly CommandId[] }
  | { readonly refused: true };

/**
 * What a press records once a key comes up: the last key that went down and can be held. Windows
 * sends AltGr as Left Ctrl then Right Alt, so the first key down would record the wrong one. A key
 * that commands use alone is theirs, and a press with no key that can be held is refused.
 * Undefined when no key went down.
 */
export function recordedKey(
  down: readonly string[],
  rules: readonly Pick<ResolvedRule, "command" | "shortcut">[],
): Recorded | undefined {
  if (!down.length) return undefined;
  const key = down.findLast(canHold);
  if (key === undefined) return { refused: true };
  const taken = new Set(
    rules.filter(({ shortcut }) => isKeyAlone(shortcut, key)).map(({ command }) => command),
  );
  return taken.size ? { taken: [...taken] } : { key };
}
