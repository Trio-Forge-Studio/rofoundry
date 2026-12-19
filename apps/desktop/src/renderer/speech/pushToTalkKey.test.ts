import { expect, it } from "vitest";
import { loadMessages } from "../i18n/catalog.ts";
import { parseShortcut, type Shortcut } from "../keybindings/rules.ts";
import { canHold, isKeyAlone, pushToTalkKeyName } from "./pushToTalkKey.ts";

it("holds Ctrl, Alt and Shift on either side and the function keys", () => {
  for (const code of [
    "ControlRight",
    "ControlLeft",
    "AltRight",
    "AltLeft",
    "ShiftRight",
    "F1",
    "F24",
  ])
    expect(canHold(code), code).toBe(true);
});

it("refuses a key that types, edits, moves, cancels or belongs to Windows", () => {
  for (const code of [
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
  expect(pushToTalkKeyName("ShiftLeft", fr)).toBe("Maj gauche");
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
