import type { Dictation } from "./dictation.ts";
import { pushToTalkKey } from "./preferences.ts";
import { isModifier } from "./pushToTalkKey.ts";

export const PENDING_MS = 200;

export type Hold =
  | { readonly key: "up" }
  | { readonly key: "pending"; readonly since: number }
  | { readonly key: "held"; readonly since: number }
  | { readonly key: "typing" };

export type KeyInput =
  | {
      readonly type: "keydown" | "keyup";
      readonly code: string;
      readonly repeat: boolean;
      readonly timeStamp: number;
    }
  | { readonly type: "blur" }
  | { readonly type: "pointer" }
  | { readonly type: "elapsed" };

export interface Step {
  readonly hold: Hold;
  readonly action: "start" | "release" | "cancel" | null;
  readonly prevent: boolean;
}

export const up: Hold = { key: "up" };

/** Windows sends AltGr as Left Control then Right Alt: that Control is no key of its own. */
function synthetic(input: Extract<KeyInput, { code: string }>, key: string, since: number) {
  return (
    key === "AltRight" &&
    input.code === "ControlLeft" &&
    (input.repeat || input.timeStamp === since)
  );
}

/** `key` is the `KeyboardEvent.code` to hold. */
export function pushToTalk(hold: Hold, input: KeyInput, key: string): Step {
  const stay: Step = { hold, action: null, prevent: false };
  // Windows takes Ctrl+Esc for the Start menu, so a hold on Ctrl sees the blur and never the Esc.
  if (input.type === "blur")
    return { hold: up, action: hold.key === "held" ? "cancel" : null, prevent: false };
  // A click or the wheel makes the key the Ctrl of a mouse chord, as a typed key makes it a shortcut's.
  if (input.type === "pointer")
    return hold.key === "pending" || hold.key === "held"
      ? { hold: { key: "typing" }, action: hold.key === "held" ? "cancel" : null, prevent: false }
      : stay;
  if (input.type === "elapsed")
    return hold.key === "pending"
      ? { hold: { key: "held", since: hold.since }, action: "start", prevent: false }
      : stay;
  const own = input.code === key;
  // A function key acts when pressed alone and a command can use it: the hold takes it.
  const taken = own && !isModifier(key);
  if (hold.key === "up")
    return own && input.type === "keydown" && !input.repeat
      ? { hold: { key: "pending", since: input.timeStamp }, action: null, prevent: taken }
      : stay;
  if (own && input.type === "keydown") return { ...stay, prevent: taken };
  if (hold.key === "typing") return own ? { hold: up, action: null, prevent: true } : stay;
  const started = hold.key === "held";
  if (own) return { hold: up, action: started ? "release" : null, prevent: true };
  if (input.type === "keyup" || synthetic(input, key, hold.since)) return stay;
  const send = input.code === "Enter" || input.code === "NumpadEnter";
  return {
    hold: { key: "typing" },
    action: started ? (send ? "release" : "cancel") : null,
    prevent: false,
  };
}

const dialog = '[role="dialog"], [role="alertdialog"], dialog[open]';
/** Surfaces that close on Esc themselves, so Esc is theirs and not dictation's. */
const surface = dialog + ', [role="menu"], [role="listbox"]';
const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function activeComposer(dictation: Dictation) {
  if (document.querySelector(dialog)) return undefined;
  const focused = document.activeElement;
  const editor =
    focused?.closest<HTMLElement>("[data-prompt-editor]") ??
    (focused?.closest(editable)
      ? undefined
      : [
          ...document.querySelectorAll<HTMLElement>(
            '.mosaic-panel[data-active="true"] [data-prompt-editor]',
          ),
        ].find((element) => element.checkVisibility()));
  const target = dictation.attached(editor?.dataset.promptEditor);
  const field = editor?.querySelector<HTMLElement>('.cm-content[contenteditable="true"]');
  return target && field ? { target, field } : undefined;
}

export function bindPushToTalk(dictation: Dictation) {
  let hold = up;
  let key = pushToTalkKey();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pressed: ReturnType<typeof activeComposer>;
  /** Puts the caret where the text goes. True when it was elsewhere, outside any text field. */
  const focus = () => {
    const active = document.activeElement;
    if (!pressed || pressed.field.contains(active) || active?.closest(editable)) return false;
    pressed.field.focus();
    return true;
  };
  /** True when a release moved the focus to the composer, for a text that is on its way. */
  const apply = (input: KeyInput, event?: Event) => {
    const step = pushToTalk(hold, input, key);
    hold = step.hold;
    if (hold.key !== "pending") clearTimeout(timer);
    if (step.prevent) event?.preventDefault();
    // The focus stays where it is until text is on its way, so a shortcut that cancels the hold
    // acts on what it would act on without the hold.
    if (step.action === "start" && pressed) dictation.start(pressed.target);
    // Only the recording this press started goes, never a text on its way.
    if (step.action === "cancel") dictation.drop();
    // A tap that recorded nothing leaves the focus and the selection alone.
    return step.action === "release" && dictation.release() && focus();
  };
  const keydown = (event: KeyboardEvent) => {
    if (
      event.key === "Escape" &&
      !document.querySelector(surface) &&
      dictation.escape(activeComposer(dictation)?.target)
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
    // A key recorded in Settings applies to the next press, never to a hold that runs.
    if (hold.key === "up") key = pushToTalkKey();
    const input = {
      type: "keydown",
      code: event.code,
      repeat: event.repeat,
      timeStamp: event.timeStamp,
    } as const;
    if (pushToTalk(hold, input, key).hold.key === "pending" && hold.key === "up") {
      pressed = activeComposer(dictation);
      if (!pressed) return;
      timer = setTimeout(() => apply({ type: "elapsed" }), PENDING_MS);
    }
    if (!apply(input, event)) return;
    // Enter went to what had the focus, so the composer never saw it: the hold sends for it.
    event.preventDefault();
    event.stopPropagation();
    if (!event.shiftKey) pressed?.field.closest("form")?.requestSubmit();
  };
  const keyup = (event: KeyboardEvent) =>
    apply(
      { type: "keyup", code: event.code, repeat: event.repeat, timeStamp: event.timeStamp },
      event,
    );
  const blur = (event: FocusEvent) => apply({ type: "blur" }, event);
  const pointer = () => apply({ type: "pointer" });
  window.addEventListener("keydown", keydown, true);
  window.addEventListener("keyup", keyup, true);
  window.addEventListener("blur", blur);
  window.addEventListener("pointerdown", pointer, true);
  window.addEventListener("wheel", pointer, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    window.removeEventListener("keydown", keydown, true);
    window.removeEventListener("keyup", keyup, true);
    window.removeEventListener("blur", blur);
    window.removeEventListener("pointerdown", pointer, true);
    window.removeEventListener("wheel", pointer, true);
  };
}
