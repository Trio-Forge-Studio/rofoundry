import type { SpeechModelId } from "@rofoundry/contracts";

export interface SpeechModelEntry {
  readonly id: SpeechModelId;
  readonly name: string;
  readonly repository: string;
  readonly revision: string;
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
}

export const DEFAULT_SPEECH_MODEL: SpeechModelEntry = {
  id: "parakeet-tdt-0.6b-v3",
  name: "Parakeet TDT 0.6B v3",
  repository: "handy-computer/parakeet-tdt-0.6b-v3-gguf",
  revision: "d8d8c32cb2017c57e5307767343e97870f8a7f53",
  file: "parakeet-tdt-0.6b-v3-Q8_0.gguf",
  bytes: 739_508_576,
  sha256: "5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7",
};

export const SPEECH_MODELS: ReadonlyArray<SpeechModelEntry> = [DEFAULT_SPEECH_MODEL];
