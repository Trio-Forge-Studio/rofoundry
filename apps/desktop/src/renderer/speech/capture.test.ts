import { afterEach, expect, it, vi } from "vitest";

import { MicrophoneError, startCapture } from "./capture.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ["NotAllowedError", "denied"],
  ["SecurityError", "denied"],
  ["NotFoundError", "unavailable"],
  ["NotReadableError", "unavailable"],
  ["AbortError", "failed"],
])(
  "rejects with a readable MicrophoneError when the browser refuses with %s",
  async (name, reason) => {
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: () => Promise.reject(new DOMException("Refused.", name)) },
    });
    const error = await startCapture(() => undefined).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(MicrophoneError);
    expect(error).toMatchObject({ reason, message: expect.stringMatching(/\w/) });
  },
);

function audio() {
  const contexts: FakeContext[] = [];
  let brokenGraphs = 0;
  let brokenModules = 0;
  let liveTracks = 0;
  let opened = 0;
  const tracks: { readyState: string; stop: () => void }[] = [];

  class FakeContext {
    state: AudioContextState = "running";
    readonly audioWorklet = {
      addModule: () => {
        if (brokenModules === 0) return Promise.resolve();
        brokenModules -= 1;
        return Promise.reject(new DOMException("The worklet did not load.", "AbortError"));
      },
    };
    constructor() {
      contexts.push(this);
    }
    suspend() {
      if (this.state !== "closed") this.state = "suspended";
      return Promise.resolve();
    }
    resume() {
      if (this.state === "closed")
        return Promise.reject(new DOMException("Closed.", "InvalidStateError"));
      this.state = "running";
      return Promise.resolve();
    }
    close() {
      this.state = "closed";
      return Promise.resolve();
    }
    createMediaStreamSource() {
      return { connect: () => undefined, disconnect: () => undefined };
    }
  }

  class FakeAnalyser {
    readonly fftSize = 2048;
    getFloatTimeDomainData() {}
  }

  class FakeWorklet extends EventTarget {
    readonly port = Object.assign(new EventTarget(), {
      start: () => undefined,
      postMessage: () => {
        queueMicrotask(() =>
          this.port.dispatchEvent(new MessageEvent("message", { data: "stopped" })),
        );
      },
    });
    constructor() {
      super();
      if (brokenGraphs > 0) {
        brokenGraphs -= 1;
        throw new DOMException("The worklet could not start.", "InvalidStateError");
      }
    }
  }

  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AnalyserNode", FakeAnalyser);
  vi.stubGlobal("AudioWorkletNode", FakeWorklet);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: () => {
        liveTracks += 1;
        opened += 1;
        const track = {
          readyState: "live",
          stop: () => {
            if (track.readyState === "ended") return;
            track.readyState = "ended";
            liveTracks -= 1;
          },
        };
        tracks.push(track);
        return Promise.resolve({ getTracks: () => [track] });
      },
    },
  });
  return {
    states: () => contexts.map((context) => context.state),
    breakNextGraph: () => void (brokenGraphs += 1),
    breakNextModule: () => void (brokenModules += 1),
    liveTracks: () => liveTracks,
    opened: () => opened,
    unplug: () => {
      for (const track of tracks) track.readyState = "ended";
      liveTracks = 0;
    },
  };
}

it("suspends the shared context when the last capture stops", async () => {
  vi.resetModules();
  const fake = audio();
  const { startCapture: capture } = await import("./capture.ts");
  const first = await capture(() => undefined);
  const second = await capture(() => undefined);
  await first.stop();
  expect(fake.states()).toEqual(["running"]);
  await second.stop();
  expect(fake.states()).toEqual(["suspended"]);
  expect(fake.liveTracks()).toBe(0);
});

it("leaves no context running after a capture fails beside an active one", async () => {
  vi.resetModules();
  const fake = audio();
  const fresh = await import("./capture.ts");
  const capture = fresh.startCapture;
  const active = await capture(() => undefined);
  fake.breakNextGraph();
  await expect(capture(() => undefined)).rejects.toBeInstanceOf(fresh.MicrophoneError);
  await fresh.prepareCapture();
  const next = await capture(() => undefined);
  expect(fake.states()).toEqual(["running", "running"]);

  await active.stop();
  await next.stop();
  expect(fake.states()).toEqual(["closed", "suspended"]);
  expect(fake.liveTracks()).toBe(0);

  const again = await capture(() => undefined);
  expect(fake.states()).toEqual(["closed", "running"]);
  await again.stop();
});

it("closes the context of a pipeline that failed to prepare, and prepares a new one next time", async () => {
  vi.resetModules();
  const fake = audio();
  const { prepareCapture } = await import("./capture.ts");
  fake.breakNextModule();
  await expect(prepareCapture()).rejects.toBeInstanceOf(DOMException);
  expect(fake.states()).toEqual(["closed"]);
  await prepareCapture();
  expect(fake.states()).toEqual(["closed", "suspended"]);
});

it("keeps the microphone open between dictations until the preference is off", async () => {
  vi.resetModules();
  const fake = audio();
  const { holdMicrophone, startCapture: capture } = await import("./capture.ts");
  await holdMicrophone(true);
  expect(fake.liveTracks()).toBe(1);
  const first = await capture(() => undefined, true);
  await first.stop();
  const second = await capture(() => undefined, true);
  await second.stop();
  expect(fake.opened()).toBe(1);
  expect(fake.liveTracks()).toBe(1);
  await holdMicrophone(false);
  expect(fake.liveTracks()).toBe(0);
});

it("opens the held microphone again when its device went away", async () => {
  vi.resetModules();
  const fake = audio();
  const { holdMicrophone, startCapture: capture } = await import("./capture.ts");
  await holdMicrophone(true);
  fake.unplug();
  const recording = await capture(() => undefined, true);
  await recording.stop();
  expect(fake.opened()).toBe(2);
  expect(fake.liveTracks()).toBe(1);
  await holdMicrophone(false);
});
