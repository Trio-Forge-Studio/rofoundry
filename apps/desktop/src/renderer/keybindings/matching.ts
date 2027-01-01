// Adapted from t3code, Copyright (c) 2026 T3 Tools Inc. (MIT). See THIRD_PARTY_NOTICES.md.
export interface ShortcutEventLike {
  getModifierState?: (key: "AltGraph") => boolean;

  code?: string;
  key: string;

  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const EVENT_CODE_SHORTCUT_KEYS: Readonly<Record<string, string>> = {
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Digit0: "0",
  Digit1: "1",
  Digit2: "2",
  Digit3: "3",
  Digit4: "4",
  Digit5: "5",
  Digit6: "6",
  Digit7: "7",
  Digit8: "8",
  Digit9: "9",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
};

// macOS US layout Option+letter glyphs (Option+P types "π"). Dead keys (E, I, N, U) report
// "Dead" alone, but their spacing accent when Cmd is also held (Safari's Cmd+Option+E is "´").
const US_MAC_OPTION_GLYPH_LETTERS: ReadonlyMap<string, string> = new Map([
  ["å", "a"],
  ["´", "e"],
  ["ˆ", "i"],
  ["˜", "n"],
  ["¨", "u"],
  ["∫", "b"],
  ["ç", "c"],
  ["∂", "d"],
  ["ƒ", "f"],
  ["©", "g"],
  ["˙", "h"],
  ["∆", "j"],
  ["˚", "k"],
  ["¬", "l"],
  ["µ", "m"],
  ["ø", "o"],
  ["π", "p"],
  ["œ", "q"],
  ["®", "r"],
  ["ß", "s"],
  ["†", "t"],
  ["√", "v"],
  ["∑", "w"],
  ["≈", "x"],
  ["¥", "y"],
  ["Ω", "z"],
]);

export function normalizeEventKey(key: string): string {
  const normalized = key.toLowerCase();
  if (normalized === "esc") return "escape";
  return normalized;
}

export function shortcutKeyFromEvent(
  event: Pick<ShortcutEventLike, "key" | "code" | "shiftKey" | "altKey">,
): string {
  const layoutKey = normalizeEventKey(event.key);
  if (/^[a-z]$/.test(layoutKey)) return layoutKey;
  // Only the US layout's glyph at its own key: other layouts and AltGr keep their character.
  const usOptionLetter = event.altKey ? US_MAC_OPTION_GLYPH_LETTERS.get(event.key) : undefined;
  if (usOptionLetter && event.code === `Key${usOptionLetter.toUpperCase()}`) return usOptionLetter;
  // An unshifted "+" is a dedicated zoom key (German, Spanish, Nordic); Czech types it on Digit1.
  const isZoomPlus = layoutKey === "+" && !event.shiftKey && !event.altKey;
  if (isZoomPlus && !event.code?.startsWith("Digit")) return layoutKey;
  const physicalKey = event.code ? EVENT_CODE_SHORTCUT_KEYS[event.code] : undefined;
  return physicalKey ?? layoutKey;
}

const SYMBOLS: ReadonlySet<string> = new Set(Object.values(EVENT_CODE_SHORTCUT_KEYS));

// Shift+"[" types "{" (US, JIS, ABNT2); AltGr and unshifted (Programmer Dvorak) braces stay braces.
export function shiftedBracketKey(event: Pick<ShortcutEventLike, "key" | "shiftKey" | "altKey">) {
  if (!event.shiftKey || event.altKey) return undefined;
  return event.key === "{" ? "[" : event.key === "}" ? "]" : undefined;
}

export function eventKeys(event: ShortcutEventLike, isMac: boolean) {
  if (!isMac && event.getModifierState?.("AltGraph") && !/^[a-z0-9]$/i.test(event.key))
    return new Set<string>();
  const layoutKey = normalizeEventKey(event.key);
  const keys = new Set([layoutKey]);
  if (layoutKey === "i\u0307") keys.add("i");
  const bracketKey = shiftedBracketKey(event);
  if (bracketKey) keys.add(bracketKey);
  // Named keys (a Neo/Bone navigation layer's arrows on letter keys) keep their own name.
  const typesCharacter = event.key.length === 1 || event.key === "Dead";
  const letterCode = typesCharacter ? event.code?.match(/^Key([A-Z])$/)?.[1] : undefined;
  const shortcutKey = shortcutKeyFromEvent(event);
  if (letterCode && !/^[a-z]$/.test(shortcutKey)) {
    keys.add(letterCode.toLowerCase());
  }
  keys.add(shortcutKey);
  return keys;
}

export function typedSymbol(event: ShortcutEventLike) {
  const key = normalizeEventKey(event.key);
  return SYMBOLS.has(key) || shiftedBracketKey(event) ? key : undefined;
}
