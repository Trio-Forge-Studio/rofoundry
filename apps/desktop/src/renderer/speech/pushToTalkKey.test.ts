import { expect, it } from "vitest";
import { loadMessages } from "../i18n/catalog.ts";
import { parseShortcut, type Shortcut } from "../keybindings/rules.ts";
import { canHold, isKeyAlone, pushToTalkKeyName, recordedKey } from "./pushToTalkKey.ts";

it("holds Ctrl and Alt on either side and the function keys", () => {
  for (const code of ["ControlRight", "ControlLeft", "AltRight", "AltLeft", "F1", "F24"])
    expect(canHold(code), code).toBe(true);
});

it("refuses a key that types, edits, moves, cancels or belongs to Windows", () => {
  for (const code of [
    // Shift types capitals, and Shift+Enter is a new line in the composer.
    "ShiftLeft",
    "ShiftRight",
    "KeyA",
    "Digit1",
    "Space",
    "Enter",
    "Tab",
    "Backspace",
    "ArrowLeft",
    "Escape",
    "CapsLock",
    "MetaLeft",
    "ContextMenu",
    "F25",
    "",
  ])
    expect(canHold(code), code).toBe(false);
});

it("names the right Ctrl key in English and in French, and a function key by its cap", async () => {
  const en = (await loadMessages("en")).appearance;
  const fr = (await loadMessages("fr")).appearance;
  expect(pushToTalkKeyName("ControlRight", en)).toBe("Right Ctrl");
  expect(pushToTalkKeyName("ControlRight", fr)).toBe("Ctrl droite");
  expect(pushToTalkKeyName("AltLeft", fr)).toBe("Alt gauche");
  expect(pushToTalkKeyName("F8", fr)).toBe("F8");
  expect(en.dictateHint(pushToTalkKeyName("ControlRight", en))).toBe("Dictate (hold Right Ctrl)");
  expect(fr.dictateHint(pushToTalkKeyName("ControlRight", fr))).toBe(
    "Dicter (maintenez Ctrl droite)",
  );
});

it("finds a command on the key alone, never one that only adds Ctrl to another key", () => {
  const shortcut = (text: string): Shortcut => {
    const parsed = parseShortcut(text, false);
    if (!parsed) throw new Error(`${text} is no shortcut.`);
    return parsed;
  };
  expect(isKeyAlone(shortcut("f8"), "F8")).toBe(true);
  expect(isKeyAlone(shortcut("ctrl+f8"), "F8")).toBe(false);
  expect(isKeyAlone(shortcut("f9"), "F8")).toBe(false);
  expect(isKeyAlone(shortcut("ctrl+k"), "ControlRight")).toBe(false);
});

const rules = [
  {
    command: "view.map",
    shortcut: { key: "f9", ctrl: false, alt: false, shift: false, meta: false },
  },
  {
    command: "tab.next",
    shortcut: { key: "f9", ctrl: false, alt: false, shift: false, meta: false },
  },
  {
    command: "tab.close",
    shortcut: { key: "f8", ctrl: true, alt: false, shift: false, meta: false },
  },
] as const;

it("records the key of a press, and refuses a press that holds no such key", () => {
  expect(recordedKey(["ControlRight"], rules)).toEqual({ key: "ControlRight" });
  expect(recordedKey(["F8"], rules)).toEqual({ key: "F8" });
  for (const press of [["KeyA"], ["Space"], ["Enter"], ["ShiftLeft"], ["ShiftRight", "KeyA"]])
    expect(recordedKey(press, rules), press.join()).toEqual({ refused: true });
});

it("records nothing when a key comes up that went down before the recording began", () => {
  expect(recordedKey([], rules)).toBeUndefined();
});

it("records Right Alt for AltGr, which Windows sends as Left Ctrl then Right Alt", () => {
  expect(recordedKey(["ControlLeft", "AltRight"], rules)).toEqual({ key: "AltRight" });
  expect(recordedKey(["ControlLeft"], rules)).toEqual({ key: "ControlLeft" });
});

it("refuses a function key that commands use alone, and names each command once", () => {
  expect(recordedKey(["F9"], rules)).toEqual({ taken: ["view.map", "tab.next"] });
  expect(recordedKey(["F9"], [...rules, ...rules])).toEqual({ taken: ["view.map", "tab.next"] });
});
