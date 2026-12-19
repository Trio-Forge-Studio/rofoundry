import type { FollowUp } from "@rofoundry/contracts";

export const defaultFollowUp: FollowUp = "steer";

/** What a send does during a running turn: the saved choice, or the other one on request. */
export function followUpFor(saved: FollowUp | undefined, other: boolean): FollowUp {
  const usual = saved ?? defaultFollowUp;
  if (!other) return usual;
  return usual === "steer" ? "queue" : "steer";
}

/**
 * Enter sends and Shift+Enter breaks the line, whatever else is held. Enter with Ctrl, Cmd or Alt
 * is left to a keyboard shortcut when one is bound to it, such as the other way of sending.
 */
export function enterKey(
  event: Pick<KeyboardEvent, "shiftKey" | "ctrlKey" | "metaKey" | "altKey">,
  bound: () => boolean,
): "send" | "newline" | "shortcut" {
  if ((event.ctrlKey || event.metaKey || event.altKey) && bound()) return "shortcut";
  return event.shiftKey ? "newline" : "send";
}

/**
 * The draft once a message is sent. The composer stays open while the message is on its way, so
 * what was typed after it stays.
 */
export function unsentText(draft: string | undefined, sent: string) {
  if (!draft?.startsWith(sent)) return draft;
  return draft.slice(sent.length).trimStart() || undefined;
}

/**
 * Reads which way a submit sends, from the flag the alternate key sets for one submit. A submit
 * that is put off, for a dictation or for images still being prepared, runs `later` instead, which
 * submits again the same way.
 */
export function submitWay(flag: { current: boolean }, submit: () => void) {
  const other = flag.current;
  flag.current = false;
  const later = () => {
    flag.current = other;
    submit();
  };
  return { other, later };
}
