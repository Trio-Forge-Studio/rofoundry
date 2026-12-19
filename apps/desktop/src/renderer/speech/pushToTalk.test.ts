import { ThreadId } from "@rofoundry/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { Dictation } from "./dictation.ts";
import { setVoicePreferences } from "./preferences.ts";
import { bindPushToTalk, pushToTalk, up, type Hold, type KeyInput } from "./pushToTalk.ts";
import { defaultPushToTalkKey } from "./pushToTalkKey.ts";

const down = (code: string, timeStamp: number, repeat = false): KeyInput => ({
  type: "keydown",
  code,
  timeStamp,
  repeat,
});
const release = (code: string, timeStamp: number): KeyInput => ({
  type: "keyup",
  code,
  timeStamp,
  repeat: false,
});
const blur: KeyInput = { type: "blur" };
const pointer: KeyInput = { type: "pointer" };
const elapsed: KeyInput = { type: "elapsed" };

function play(sequence: readonly KeyInput[], key = defaultPushToTalkKey) {
  let hold: Hold = up;
  return sequence.map((input) => {
    const step = pushToTalk(hold, input, key);
    hold = step.hold;
    return step.action ?? (step.prevent ? "prevent" : "-");
  });
}

describe("pushToTalk", () => {
  it("starts once Right Ctrl is held past the pending window, and releases on its keyup", () => {
    expect(defaultPushToTalkKey).toBe("ControlRight");
    expect(play([down("ControlRight", 100), elapsed, release("ControlRight", 900)])).toEqual([
      "-",
      "start",
      "release",
    ]);
    expect(
      pushToTalk({ key: "held", since: 100 }, release("ControlRight", 900), "ControlRight").prevent,
    ).toBe(true);
  });

  it("starts nothing for a Right Ctrl tap shorter than the pending window", () => {
    expect(play([down("ControlRight", 100), release("ControlRight", 160), elapsed])).toEqual([
      "-",
      "prevent",
      "-",
    ]);
  });

  it("starts nothing for AltGr, which Windows sends as Left Ctrl and Right Alt", () => {
    expect(
      play([
        down("ControlLeft", 100),
        down("AltRight", 100),
        elapsed,
        down("ControlLeft", 600, true),
        down("AltRight", 600, true),
        down("Digit0", 700),
        release("Digit0", 760),
        release("ControlLeft", 900),
        release("AltRight", 900),
      ]),
    ).toEqual(["-", "-", "-", "-", "-", "-", "-", "-", "-"]);
  });

  it("starts nothing when Right Ctrl is the Ctrl of a shortcut, and lets the shortcut through", () => {
    for (const code of ["KeyC", "KeyV", "Enter"]) {
      expect(
        play([
          down("ControlRight", 100),
          down(code, 180),
          elapsed,
          release(code, 240),
          release("ControlRight", 400),
        ]),
      ).toEqual(["-", "-", "-", "-", "prevent"]);
      expect(
        pushToTalk({ key: "pending", since: 100 }, down(code, 180), "ControlRight").prevent,
      ).toBe(false);
    }
  });

  it("stays out of the shortcuts that follow while Right Ctrl remains down", () => {
    expect(
      play([
        down("ControlRight", 100),
        down("KeyA", 150),
        release("KeyA", 200),
        elapsed,
        down("KeyC", 600),
        release("KeyC", 650),
        release("ControlRight", 900),
      ]),
    ).toEqual(["-", "-", "-", "-", "-", "-", "prevent"]);
  });

  it("cancels when a shortcut key goes down after the start, and lets it through", () => {
    for (const code of ["KeyC", "ControlLeft", "Escape"])
      expect(
        play([down("ControlRight", 100), elapsed, down(code, 400), release("ControlRight", 800)]),
      ).toEqual(["-", "start", "cancel", "prevent"]);
    expect(pushToTalk({ key: "held", since: 100 }, down("KeyC", 400), "ControlRight").prevent).toBe(
      false,
    );
  });

  it("cancels when AltGr goes down after the start", () => {
    expect(
      play([
        down("ControlRight", 100),
        elapsed,
        down("ControlLeft", 400),
        down("AltRight", 400),
        down("Digit0", 500),
        release("ControlRight", 800),
      ]),
    ).toEqual(["-", "start", "cancel", "-", "-", "prevent"]);
  });

  it("releases on Enter after the start and lets Enter through to send", () => {
    expect(
      play([down("ControlRight", 100), elapsed, down("Enter", 900), release("ControlRight", 950)]),
    ).toEqual(["-", "start", "release", "prevent"]);
    expect(
      pushToTalk({ key: "held", since: 100 }, down("Enter", 900), "ControlRight").prevent,
    ).toBe(false);
    expect(play([down("ControlRight", 100), elapsed, down("NumpadEnter", 900)])).toEqual([
      "-",
      "start",
      "release",
    ]);
  });

  it("cancels on a window blur while held, and drops a pending press", () => {
    expect(play([down("ControlRight", 100), elapsed, blur, release("ControlRight", 900)])).toEqual([
      "-",
      "start",
      "cancel",
      "-",
    ]);
    expect(play([down("ControlRight", 100), blur, elapsed])).toEqual(["-", "-", "-"]);
    expect(play([blur])).toEqual(["-"]);
  });

  it("starts nothing when a click or the wheel makes Right Ctrl the Ctrl of a mouse chord", () => {
    expect(
      play([down("ControlRight", 100), pointer, elapsed, release("ControlRight", 900)]),
    ).toEqual(["-", "-", "-", "prevent"]);
    expect(play([pointer, down("ControlRight", 100), elapsed])).toEqual(["-", "-", "start"]);
  });

  it("cancels on a click or the wheel after the start, and inserts nothing on the release", () => {
    expect(
      play([down("ControlRight", 100), elapsed, pointer, pointer, release("ControlRight", 900)]),
    ).toEqual(["-", "start", "cancel", "-", "prevent"]);
  });

  it("does not start on Left Ctrl or on a key repeat that arrives without its first press", () => {
    expect(play([down("ControlLeft", 100), elapsed, release("ControlLeft", 400)])).toEqual([
      "-",
      "-",
      "-",
    ]);
    expect(play([down("ControlRight", 100, true), elapsed, release("ControlRight", 400)])).toEqual([
      "-",
      "-",
      "-",
    ]);
  });

  it("starts again after a full release", () => {
    expect(
      play([
        down("ControlRight", 100),
        elapsed,
        release("ControlRight", 500),
        down("ControlRight", 900),
        elapsed,
        release("ControlRight", 1300),
      ]),
    ).toEqual(["-", "start", "release", "-", "start", "release"]);
  });
});

describe("pushToTalk with a recorded key", () => {
  it("starts on the recorded key and no longer on Right Ctrl", () => {
    expect(play([down("AltLeft", 100), elapsed, release("AltLeft", 900)], "AltLeft")).toEqual([
      "-",
      "start",
      "release",
    ]);
    expect(
      play([down("ControlRight", 100), elapsed, release("ControlRight", 900)], "AltLeft"),
    ).toEqual(["-", "-", "-"]);
  });

  it("keeps a function key from its own action and from a command while it is held", () => {
    expect(
      play([down("F8", 100), elapsed, down("F8", 600, true), release("F8", 900)], "F8"),
    ).toEqual(["prevent", "start", "prevent", "release"]);
    expect(play([down("F8", 100), down("KeyA", 150), down("F8", 600, true)], "F8")).toEqual([
      "prevent",
      "-",
      "prevent",
    ]);
    expect(play([down("F9", 100), elapsed], "F8")).toEqual(["-", "-"]);
  });

  it("ignores the Control keys that an AltGr layout adds around a recorded Right Alt", () => {
    expect(
      play(
        [
          down("ControlLeft", 100),
          down("AltRight", 100),
          elapsed,
          down("ControlLeft", 600, true),
          down("AltRight", 600, true),
          release("ControlLeft", 900),
          release("AltRight", 900),
        ],
        "AltRight",
      ),
    ).toEqual(["-", "-", "start", "-", "-", "-", "release"]);
    expect(
      play(
        [down("AltRight", 100), down("ControlLeft", 100), elapsed, release("AltRight", 700)],
        "AltRight",
      ),
    ).toEqual(["-", "-", "start", "release"]);
  });

  it("cancels a recorded Right Alt on an AltGr character and on a real Control press", () => {
    expect(
      play(
        [
          down("ControlLeft", 100),
          down("AltRight", 100),
          down("Digit0", 220),
          elapsed,
          release("Digit0", 300),
          release("ControlLeft", 520),
          release("AltRight", 520),
        ],
        "AltRight",
      ),
    ).toEqual(["-", "-", "-", "-", "-", "-", "prevent"]);
    expect(
      play(
        [down("AltRight", 100), elapsed, down("ControlLeft", 400), release("AltRight", 800)],
        "AltRight",
      ),
    ).toEqual(["-", "start", "cancel", "prevent"]);
  });
});

const thread = ThreadId.make(crypto.randomUUID());

/**
 * A window with one composer and the surfaces that are open over it. The focus is in the composer,
 * or on a message of its panel.
 */
function page(
  open: readonly string[] = [],
  focused: "composer" | "message" = "composer",
  kept = true,
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const calls: string[] = [];
  let inside = focused === "composer";
  const field = {
    focus: () => {
      inside = true;
      calls.push("focus");
    },
    contains: () => inside,
    closest: () => ({ requestSubmit: () => calls.push("submit") }),
  };
  const editor = {
    dataset: { promptEditor: thread },
    querySelector: () => field,
    checkVisibility: () => true,
  };
  vi.stubGlobal("window", {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
    removeEventListener: () => undefined,
    localStorage: { setItem: () => undefined },
  });
  vi.stubGlobal("document", {
    activeElement: {
      closest: (selector: string) =>
        focused === "composer" && selector === "[data-prompt-editor]" ? editor : null,
    },
    querySelector: (selector: string) => (open.some((role) => selector.includes(role)) ? {} : null),
    querySelectorAll: () => [editor],
  });
  const dictation = new Dictation(
    {
      now: () => 0,
      delay: () => Promise.resolve(),
      every: () => () => undefined,
      dictate: () => Stream.empty,
      send: () => Effect.void,
      finish: () => Effect.void,
      warm: Effect.void,
      prepare: () => Promise.resolve(),
      capture: () => Promise.reject(new Error("No microphone in a test.")),
      model: () => "ready",
      words: () => [],
      cleaner: () => "off",
      clean: () => Effect.succeed(""),
      keep: () => undefined,
    },
    () => undefined,
  );
  dictation.attach(thread, { pin: () => ({ before: "", after: "" }), insert: () => true });
  vi.spyOn(dictation, "start").mockImplementation((target) => calls.push("start " + target));
  vi.spyOn(dictation, "release").mockImplementation(() => {
    calls.push("release");
    return kept;
  });
  vi.spyOn(dictation, "drop").mockImplementation(() => calls.push("drop"));
  vi.spyOn(dictation, "escape").mockImplementation((target) => {
    calls.push("escape " + target);
    return true;
  });
  const unbind = bindPushToTalk(dictation);
  const press = (type: "keydown" | "keyup", code: string, key: string, timeStamp: number) => {
    const event = {
      code,
      key,
      timeStamp,
      repeat: false,
      shiftKey: false,
      prevented: false,
      stopped: false,
      preventDefault() {
        event.prevented = true;
      },
      stopPropagation() {
        event.stopped = true;
      },
    };
    listeners.get(type)?.(event);
    return event;
  };
  const leave = () => listeners.get("blur")?.({});
  const click = () => listeners.get("pointerdown")?.({});
  const scroll = () => listeners.get("wheel")?.({});
  return { calls, press, leave, click, scroll, unbind };
}

describe("bindPushToTalk", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("drops only the press's own recording when a shortcut follows a long hold on Right Ctrl", () => {
    vi.useFakeTimers();
    const p = page();
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    const copy = p.press("keydown", "KeyC", "c", 400);
    p.press("keyup", "ControlRight", "Control", 500);
    expect(p.calls).toEqual(["start " + thread, "drop"]);
    expect(copy.prevented).toBe(false);
    p.unbind();
  });

  it("leaves a quick Right Ctrl shortcut and AltGr alone", () => {
    vi.useFakeTimers();
    const p = page();
    p.press("keydown", "ControlRight", "Control", 100);
    p.press("keydown", "KeyV", "v", 150);
    vi.advanceTimersByTime(250);
    p.press("keyup", "ControlRight", "Control", 500);
    p.press("keydown", "ControlLeft", "Control", 600);
    p.press("keydown", "AltRight", "AltGraph", 600);
    vi.advanceTimersByTime(250);
    p.press("keyup", "AltRight", "AltGraph", 900);
    expect(p.calls).toEqual([]);
    p.unbind();
  });

  it("uses a recorded key from its next press, and Right Ctrl again after a reset", () => {
    vi.useFakeTimers();
    const p = page();
    const hold = (code: string, at: number) => {
      const event = p.press("keydown", code, code, at);
      vi.advanceTimersByTime(250);
      p.press("keyup", code, code, at + 400);
      return event;
    };
    setVoicePreferences({ pushToTalkKey: "F8" });
    hold("ControlRight", 100);
    expect(p.calls).toEqual([]);
    expect(hold("F8", 1000).prevented).toBe(true);
    expect(p.calls).toEqual(["start " + thread, "release"]);
    setVoicePreferences({ pushToTalkKey: undefined });
    hold("F8", 2000);
    hold("ControlRight", 3000);
    expect(p.calls).toEqual(["start " + thread, "release", "start " + thread, "release"]);
    p.unbind();
  });

  it("leaves the focus on a message when a shortcut cancels a long hold", () => {
    vi.useFakeTimers();
    const p = page([], "message");
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    const copy = p.press("keydown", "KeyC", "c", 500);
    p.press("keyup", "ControlRight", "Control", 600);
    expect(p.calls).toEqual(["start " + thread, "drop"]);
    expect(copy).toMatchObject({ prevented: false, stopped: false });
    p.unbind();
  });

  it("moves the focus to the composer when the key comes up and the text is on its way", () => {
    vi.useFakeTimers();
    const p = page([], "message");
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    expect(p.calls).toEqual(["start " + thread]);
    p.press("keyup", "ControlRight", "Control", 900);
    expect(p.calls).toEqual(["start " + thread, "release", "focus"]);
    p.unbind();
  });

  it("leaves the focus on a message when the release kept no recording", () => {
    vi.useFakeTimers();
    const p = page([], "message", false);
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    p.press("keyup", "ControlRight", "Control", 400);
    expect(p.calls).toEqual(["start " + thread, "release"]);
    p.unbind();
  });

  it("sends no draft on Enter when the hold recorded nothing, and leaves Enter alone", () => {
    vi.useFakeTimers();
    const p = page([], "message", false);
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    const enter = p.press("keydown", "Enter", "Enter", 400);
    expect(p.calls).toEqual(["start " + thread, "release"]);
    expect(enter).toMatchObject({ prevented: false, stopped: false });
    p.unbind();
  });

  it.each(["click", "scroll"] as const)("drops the recording on a %s during the hold", (act) => {
    vi.useFakeTimers();
    const p = page([], "message");
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    p[act]();
    p.press("keyup", "ControlRight", "Control", 900);
    expect(p.calls).toEqual(["start " + thread, "drop"]);
    p.unbind();
  });

  it("starts nothing for a quick Right Ctrl click", () => {
    vi.useFakeTimers();
    const p = page([], "message");
    p.press("keydown", "ControlRight", "Control", 100);
    p.click();
    vi.advanceTimersByTime(250);
    p.press("keyup", "ControlRight", "Control", 900);
    expect(p.calls).toEqual([]);
    p.unbind();
  });

  it("sends on Enter during a hold that began on a message, and keeps Enter from the message", () => {
    vi.useFakeTimers();
    const p = page([], "message");
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    const enter = p.press("keydown", "Enter", "Enter", 900);
    expect(p.calls).toEqual(["start " + thread, "release", "focus", "submit"]);
    expect(enter).toMatchObject({ prevented: true, stopped: true });
    p.unbind();
  });

  it("leaves Enter to the composer when the hold began there", () => {
    vi.useFakeTimers();
    const p = page();
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    const enter = p.press("keydown", "Enter", "Enter", 900);
    expect(p.calls).toEqual(["start " + thread, "release"]);
    expect(enter).toMatchObject({ prevented: false, stopped: false });
    p.unbind();
  });

  it("drops the recording when the window loses focus during the hold", () => {
    vi.useFakeTimers();
    const p = page([], "message");
    p.press("keydown", "ControlRight", "Control", 100);
    vi.advanceTimersByTime(250);
    p.leave();
    p.press("keyup", "ControlRight", "Control", 900);
    expect(p.calls).toEqual(["start " + thread, "drop"]);
    p.unbind();
  });

  it("escapes the dictation in the focused composer and keeps Esc from the page", () => {
    const p = page();
    const event = p.press("keydown", "Escape", "Escape", 100);
    expect(p.calls).toEqual(["escape " + thread]);
    expect(event.prevented).toBe(true);
    p.unbind();
  });

  it.each(['[role="dialog"]', '[role="alertdialog"]', '[role="menu"]', '[role="listbox"]'])(
    "leaves Esc to an open %s",
    (surface) => {
      const p = page([surface]);
      const event = p.press("keydown", "Escape", "Escape", 100);
      expect(p.calls).toEqual([]);
      expect(event.prevented).toBe(false);
      p.unbind();
    },
  );
});
