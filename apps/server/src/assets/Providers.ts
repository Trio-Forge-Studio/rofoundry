import type { AssetRequest, ImageGenerator, ProjectId } from "@rofoundry/contracts";
import { generationKey } from "./GenerationKeys.ts";
import { problem } from "../threads/Conversation.ts";
import { inLinuxEngine } from "../wsl/Channel.ts";
import { linuxInspection } from "../wsl/LinuxBlender.ts";
import { elevenLabsAudio } from "./Audio.ts";
import { chatGPTImage, googleImage, openAIImage } from "./Images.ts";
import { inspectModel } from "./Models.ts";
import type { Input, Output } from "./Generate.ts";

export type GenerationInput = Input & {
  projectId: ProjectId;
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
  generator: AssetRequest["generator"],
  { projectId, ...input }: GenerationInput,
  signal: AbortSignal,
): Promise<Output> {
  const { kind } = input;
  if (kind === "sound" || kind === "music") {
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
