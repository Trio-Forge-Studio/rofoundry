import type { SpeechCompute } from "@rofoundry/contracts";
import * as Stream from "effect/Stream";
import { runtime, Session } from "../atoms.ts";

export const speechStatusAtom = runtime.atom(
  Stream.unwrap(Session.useSync(({ client }) => client.watchSpeech())),
);
export const downloadSpeechModelAtom = runtime.fn(() =>
  Session.use(({ client }) => client.downloadSpeechModel()),
);
export const cancelSpeechModelDownloadAtom = runtime.fn(() =>
  Session.use(({ client }) => client.cancelSpeechModelDownload()),
);
export const speechDevicesAtom = runtime.atom(Session.use(({ client }) => client.speechDevices()));
export const warmDictationAtom = runtime.fn((compute: SpeechCompute) =>
  Session.use(({ client }) => client.warmDictation({ compute })),
);
export const deleteSpeechModelAtom = runtime.fn(() =>
  Session.use(({ client }) => client.deleteSpeechModel()),
);
