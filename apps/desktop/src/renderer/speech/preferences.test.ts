import { afterEach, beforeAll, expect, it, vi } from "vitest";

/** The preferences as the app reads them on start, from what an earlier run saved. */
async function start(saved?: object) {
  const storage = new Map<string, string>();
  if (saved) storage.set("voice-preferences-v1", JSON.stringify(saved));
  vi.resetModules();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
  return { ...(await import("./preferences.ts")), storage };
}

// The first import transforms the module and what it imports, which can take seconds under load.
beforeAll(async () => {
  await import("./preferences.ts");
}, 30_000);

afterEach(() => {
  vi.unstubAllGlobals();
});

const before = { look: "dots", position: "composer", cleanup: true } as const;
/** What the app reads from `before`: settings added since take their default. */
const read = { ...before, compute: "gpu", keepMicrophoneOpen: false } as const;

it("holds Right Ctrl when no key was ever chosen", async () => {
  expect((await start()).pushToTalkKey()).toBe("ControlRight");
});

it("gives Right Ctrl to preferences saved before the key could be chosen, and keeps them", async () => {
  const { pushToTalkKey, voicePreferences } = await start(before);
  expect(voicePreferences()).toEqual(read);
  expect(pushToTalkKey()).toBe("ControlRight");
});

it("applies a recorded key at once and reads it again on the next start", async () => {
  const first = await start(before);
  first.setVoicePreferences({ pushToTalkKey: "F8" });
  expect(first.pushToTalkKey()).toBe("F8");
  const saved: unknown = JSON.parse(first.storage.get("voice-preferences-v1") ?? "");
  expect(saved).toEqual({ ...read, pushToTalkKey: "F8" });
  expect((await start({ ...before, pushToTalkKey: "F8" })).pushToTalkKey()).toBe("F8");
});

it("goes back to Right Ctrl on a reset, and saves no key", async () => {
  const { pushToTalkKey, setVoicePreferences, storage } = await start({
    ...before,
    pushToTalkKey: "AltLeft",
  });
  expect(pushToTalkKey()).toBe("AltLeft");
  setVoicePreferences({ pushToTalkKey: undefined });
  expect(pushToTalkKey()).toBe("ControlRight");
  expect(JSON.parse(storage.get("voice-preferences-v1") ?? "")).toEqual(read);
});

it.each(["KeyA", "ShiftLeft", "ShiftRight"])(
  "holds Right Ctrl when the saved key is %s, which cannot be held, and keeps the other preferences",
  async (saved) => {
    const { pushToTalkKey, voicePreferences } = await start({ ...before, pushToTalkKey: saved });
    expect(pushToTalkKey()).toBe("ControlRight");
    expect(voicePreferences().look).toBe("dots");
  },
);
