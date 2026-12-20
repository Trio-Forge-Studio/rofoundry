import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import type { SpeechDevice, SpeechDevices } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import type * as Transcribe from "transcribe-cpp";

import { firstPreview, type PreviewPace, previewDue } from "./previewPace.ts";

export const EngineRequest = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("load"),
    path: Schema.String,
    device: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("devices") }),
  Schema.Struct({ kind: Schema.Literal("open"), vocabulary: Schema.Array(Schema.String) }),
  Schema.Struct({
    kind: Schema.Literals(["feed", "append"]),
    pcm: Schema.declare((input): input is Int16Array => input instanceof Int16Array),
  }),
  Schema.Struct({ kind: Schema.Literal("finish") }),
  Schema.Struct({ kind: Schema.Literal("reset") }),
]);
export type EngineRequest = typeof EngineRequest.Type;

const Envelope = Schema.Struct({ id: Schema.Int, request: EngineRequest });

class EngineFailure extends Schema.TaggedError<EngineFailure>()("EngineFailure", {
  message: Schema.String,
}) {}

class AudioTooLong extends Schema.TaggedError<AudioTooLong>()("AudioTooLong", {
  message: Schema.String,
}) {}

const SHORTEST_SPLIT = 4_000;

const engineFailure = (cause: unknown) => new EngineFailure({ message: String(cause) });

const call = <A>(work: () => Promise<A>) => Effect.tryPromise({ try: work, catch: engineFailure });

interface Dictation {
  readonly vocabulary: readonly string[];
  readonly audio: Float32Array[];
  samples: number;
  pace: PreviewPace;
}

let session: Transcribe.Session | undefined;
let dictation: Dictation | undefined;

const loaded = Effect.suspend(() =>
  session ? Effect.succeed(session) : new EngineFailure({ message: "No model is loaded." }),
);
const open = Effect.suspend(() =>
  dictation ? Effect.succeed(dictation) : new EngineFailure({ message: "No dictation is open." }),
);

const close = () => {
  dictation = undefined;
};

const joined = ({ audio, samples }: Dictation) => {
  const recording = new Float32Array(samples);
  let offset = 0;
  for (const chunk of audio) {
    recording.set(chunk, offset);
    offset += chunk.length;
  }
  return recording;
};

const transcribe = (
  current: Transcribe.Session,
  pcm: Float32Array,
  vocabulary: readonly string[],
): Effect.Effect<string, EngineFailure> =>
  Effect.gen(function* () {
    const speech = yield* call(() => import("transcribe-cpp"));
    return yield* Effect.tryPromise({
      // The model detects the spoken language.
      try: () => current.run(pcm, { vocabulary }),
      catch: (cause) =>
        cause instanceof speech.InputTooLong || cause instanceof speech.OutputTruncated
          ? new AudioTooLong({ message: String(cause) })
          : engineFailure(cause),
    }).pipe(
      Effect.map((result) => result.text.trim()),
      Effect.catchTag("AudioTooLong", (error) => {
        if (pcm.length <= SHORTEST_SPLIT) return Effect.fail(engineFailure(error.message));
        const middle = Math.floor(pcm.length / 2);
        return Effect.all([
          transcribe(current, pcm.subarray(0, middle), vocabulary),
          transcribe(current, pcm.subarray(middle), vocabulary),
        ]).pipe(Effect.map((halves) => halves.filter(Boolean).join(" ")));
      }),
    );
  });

const deviceId = (device: Transcribe.BackendInfo) =>
  device.kind === "cpu" ? "cpu" : (device.deviceUuid ?? device.deviceId ?? device.name);

/** The Vulkan devices, a dedicated graphics card first. */
const graphicsCards = Effect.gen(function* () {
  const speech = yield* call(() => import("transcribe-cpp"));
  const backends = yield* call(() => speech.getAvailableBackendsAsync());
  const cards = backends.filter((device) => device.kind === "vulkan");
  return {
    cards: [
      ...cards.filter((device) => device.deviceType === "gpu"),
      ...cards.filter((device) => device.deviceType !== "gpu"),
    ],
    cpu: backends.find((device) => device.kind === "cpu"),
  };
});

const handle = Effect.fnUntraced(function* (request: EngineRequest) {
  switch (request.kind) {
    case "load": {
      const speech = yield* call(() => import("transcribe-cpp"));
      const { cards } = yield* graphicsCards;
      const gpu =
        request.device === "cpu"
          ? undefined
          : (cards.find((device) => deviceId(device) === request.device) ?? cards[0]);
      const model = yield* call(() =>
        speech.TranscribeModel.load(request.path, gpu ? { device: gpu } : { backend: "cpu" }),
      );
      session = model.createSession();
      const warming = session;
      // The first decode on a graphics card compiles its shaders, which took 12 s on an RTX 3060.
      // A second of silence pays that here, so the first dictation shows its preview at once.
      yield* Effect.ignore(call(() => warming.run(new Float32Array(16_000))));
      const device: SpeechDevice = {
        name: model.device.description.trim(),
        kind: model.device.deviceType === "cpu" ? "cpu" : "gpu",
      };
      return device;
    }
    case "devices": {
      const { cards, cpu } = yield* graphicsCards;
      const devices: SpeechDevices = {
        devices: [
          ...cards.map((device) => ({
            id: deviceId(device),
            name: device.description.trim(),
            kind: device.deviceType === "igpu" ? ("igpu" as const) : ("gpu" as const),
          })),
          { id: "cpu", name: cpu?.description.trim() || "CPU", kind: "cpu" },
        ],
        automatic: cards[0] ? deviceId(cards[0]) : "cpu",
      };
      return devices;
    }
    case "open": {
      yield* loaded;
      close();
      dictation = { vocabulary: request.vocabulary, audio: [], samples: 0, pace: firstPreview };
      return null;
    }
    case "append":
    case "feed": {
      const current = yield* loaded;
      const heard = yield* open;
      heard.audio.push(Float32Array.from(request.pcm, (sample) => sample / 32768));
      heard.samples += request.pcm.length;
      if (request.kind === "append" || !previewDue(heard.pace, heard.samples, Date.now()))
        return null;
      const started = Date.now();
      const text = yield* transcribe(current, joined(heard), heard.vocabulary);
      const endedAt = Date.now();
      heard.pace = { samples: heard.samples, endedAt, tookMs: endedAt - started };
      return { committed: text, tentative: "" };
    }
    case "finish": {
      const current = yield* loaded;
      const heard = yield* open;
      close();
      return heard.samples === 0 ? "" : yield* transcribe(current, joined(heard), heard.vocabulary);
    }
    case "reset":
  }
  close();
  return null;
});

const serve = Effect.gen(function* () {
  const requests = yield* Queue.unbounded<typeof Envelope.Type>();
  const decode = Schema.decodeUnknownOption(Envelope);
  process.on("message", (message) => {
    const envelope = decode(message);
    if (Option.isSome(envelope)) Queue.offerUnsafe(requests, envelope.value);
  });
  // Native teardown during inference can crash, so the worker ends without it.
  process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));
  return yield* Effect.forever(
    Effect.gen(function* () {
      const { id, request } = yield* Queue.take(requests);
      const exit = yield* Effect.exit(handle(request));
      const failure = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
      process.send?.(
        Exit.isSuccess(exit)
          ? { id, ok: true, value: exit.value }
          : { id, ok: false, error: failure instanceof Error ? failure.message : String(failure) },
      );
    }),
  );
});

NodeRuntime.runMain(serve, { disableErrorReporting: true });
