import * as Schema from "effect/Schema";
import { Rpc, RpcGroup } from "effect/rpc";
import { TextModel } from "./providers.ts";

export const SPEECH_SAMPLE_RATE = 16_000;

export const SpeechModelId = Schema.Literal("parakeet-unified-en-0.6b");
export type SpeechModelId = typeof SpeechModelId.Type;

export const SpeechModel = Schema.Struct({
  id: SpeechModelId,
  name: Schema.String,
  bytes: Schema.Int,
});
export type SpeechModel = typeof SpeechModel.Type;

export const SpeechModelState = Schema.Union([
  Schema.Struct({ state: Schema.Literal("missing") }),
  Schema.Struct({
    state: Schema.Literal("downloading"),
    received: Schema.Int,
    total: Schema.Int,
  }),
  Schema.Struct({ state: Schema.Literal("ready") }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);
export type SpeechModelState = typeof SpeechModelState.Type;

export const SpeechDevice = Schema.Struct({
  name: Schema.String,
  kind: Schema.Literals(["gpu", "cpu"]),
});
export type SpeechDevice = typeof SpeechDevice.Type;

export const SpeechStatus = Schema.Struct({
  model: SpeechModel,
  download: SpeechModelState,
  device: Schema.NullOr(SpeechDevice),
});
export type SpeechStatus = typeof SpeechStatus.Type;

export const DictationId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("DictationId"));
export type DictationId = typeof DictationId.Type;

export const DictionaryWord = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64));
export const DictionaryWords = Schema.Array(DictionaryWord).check(Schema.isMaxLength(500));

export const Int16PcmBase64 = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256 * 1024),
  Schema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/),
);

export const DictationUpdate = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("listening"), device: SpeechDevice }),
  Schema.Struct({
    kind: Schema.Literal("preview"),
    committed: Schema.String,
    tentative: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("final"), text: Schema.String }),
]);
export type DictationUpdate = typeof DictationUpdate.Type;

/**
 * Where the speech model runs: `"cpu"`, the id of a device from `speechDevices`, or `"gpu"` for the
 * best graphics card. A graphics card falls back to the CPU when it cannot load the model.
 */
export const SpeechCompute = Schema.String.check(Schema.isMaxLength(200));
export type SpeechCompute = typeof SpeechCompute.Type;

export const SpeechDeviceChoice = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: Schema.Literals(["gpu", "igpu", "cpu"]),
});
export type SpeechDeviceChoice = typeof SpeechDeviceChoice.Type;

/** The devices that can run the model, and the one `"gpu"` picks. */
export const SpeechDevices = Schema.Struct({
  devices: Schema.Array(SpeechDeviceChoice),
  automatic: Schema.String,
});
export type SpeechDevices = typeof SpeechDevices.Type;

export class SpeechError extends Schema.TaggedError<SpeechError>()("SpeechError", {
  reason: Schema.Literals([
    "model-missing",
    "busy",
    "engine",
    "download",
    "unknown-dictation",
    "cleanup",
  ]),
  detail: Schema.String,
}) {
  override get message() {
    return this.detail;
  }
}

/** Composer text on each side of the cursor that cleanup reads. */
export const CLEANUP_CONTEXT_CHARACTERS = 1_500;

/**
 * The longest the server waits for a provider to clean a transcript of this many characters.
 * Codex at low effort took about 9 seconds and 3.6 more per 1,000 characters, so this allows twice that.
 */
export const cleanupTimeoutMs = (transcriptLength: number) => 20_000 + 8 * transcriptLength;

/** The longest the server then spends asking a failed provider why it failed. */
export const CLEANUP_DIAGNOSIS_MS = 5_000;

/** How long the renderer waits for a cleanup: the server's longest answer and a margin. */
export const cleanupWaitMs = (transcriptLength: number) =>
  cleanupTimeoutMs(transcriptLength) + CLEANUP_DIAGNOSIS_MS + 5_000;

const ComposerText = Schema.String.check(Schema.isMaxLength(20_000));

export const CleanupDictationInput = Schema.Struct({
  transcript: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
  before: ComposerText,
  after: ComposerText,
  words: DictionaryWords,
  model: TextModel,
});
export type CleanupDictationInput = typeof CleanupDictationInput.Type;

/**
 * The calls that transcribe speech. A server on Windows answers them for every
 * engine, so the model can use the Windows GPU while agents run in WSL2.
 */
export const SpeechRpcs = RpcGroup.make(
  Rpc.make("watchSpeech", { stream: true, success: SpeechStatus }),
  Rpc.make("downloadSpeechModel", { error: SpeechError }),
  Rpc.make("cancelSpeechModelDownload"),
  Rpc.make("deleteSpeechModel", { error: SpeechError }),
  Rpc.make("speechDevices", { success: SpeechDevices, error: SpeechError }),
  Rpc.make("warmDictation", { payload: { compute: SpeechCompute }, error: SpeechError }),
  Rpc.make("dictate", {
    payload: { id: DictationId, words: DictionaryWords, compute: SpeechCompute },
    stream: true,
    success: DictationUpdate,
    error: SpeechError,
  }),
  Rpc.make("dictationAudio", {
    payload: { id: DictationId, pcm: Int16PcmBase64 },
    error: SpeechError,
  }),
  Rpc.make("finishDictation", { payload: { id: DictationId }, error: SpeechError }),
);
