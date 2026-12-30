import { type ModelFile, ModelInspection } from "../assets/Script.ts";
import { problem } from "../threads/Conversation.ts";
import { host } from "./Channel.ts";
import { WslError } from "./Setup.ts";

export async function linuxInspection(file: ModelFile, signal: AbortSignal) {
  if (signal.aborted) throw problem("Blender was cancelled.");
  return host(ModelInspection, "inspectModel", [file], undefined, undefined, signal).catch(
    (error: unknown) => {
      throw problem(
        error instanceof WslError ? error.message : "Blender could not open this model.",
      );
    },
  );
}
