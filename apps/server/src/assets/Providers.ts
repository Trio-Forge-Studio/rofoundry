import type { AssetGenerator, ImageGenerator, ProjectId, TextModel } from "@rofoundry/contracts";
import { generationKey } from "./GenerationKeys.ts";
import { problem } from "../threads/Conversation.ts";
import { inLinuxEngine } from "../wsl/Channel.ts";
import { linuxBlender, linuxInspection } from "../wsl/LinuxBlender.ts";
import { elevenLabsAudio } from "./Audio.ts";
import { chatGPTImage, googleImage, openAIImage } from "./Images.ts";
import { agentModel, scriptedModel } from "./Script.ts";
import { blenderModel, inspectModel } from "./Models.ts";
import type { Input, Output } from "./Generate.ts";

export type GenerationInput = Input & {
  projectId: ProjectId;
  agent?: { cwd: string; model: TextModel };
};

export const inspect = inLinuxEngine ? linuxInspection : inspectModel;

/** The image generators that have a saved API key for this project. */
export async function keyedImageGenerators(
  projectId: ProjectId,
  signal: AbortSignal,
): Promise<ImageGenerator[]> {
  const providers = ["openai", "google"] as const;
  const keys = await Promise.all(
    providers.map((provider) => generationKey(projectId, provider, signal)),
  );
  return providers.filter((_, index) => keys[index]);
}

export async function generate(
  generator: AssetGenerator,
  { projectId, agent, ...input }: GenerationInput,
  signal: AbortSignal,
): Promise<Output> {
  const { kind } = input;
  if (kind === "model") {
    if (input.reference) throw problem("Blender model generation requires a text prompt alone.");
    const render = inLinuxEngine ? linuxBlender : blenderModel;
    if (generator === "agent" && input.script)
      return scriptedModel(input, input.script, render, signal);
    if (generator === "agent" && agent) return agentModel(input, agent, render, signal);
  } else if (kind === "sound" || kind === "music") {
    if (generator === "elevenlabs")
      return elevenLabsAudio(await generationKey(projectId, generator, signal), input, signal);
  } else {
    if (generator === "chatgpt") return chatGPTImage(input, signal);
    if (generator === "openai")
      return openAIImage(await generationKey(projectId, generator, signal), input, signal);
    if (generator === "google")
      return googleImage(await generationKey(projectId, generator, signal), input, signal);
  }
  throw problem("Choose a generator that supports this asset type.");
}
