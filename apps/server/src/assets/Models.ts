import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { isolated, sdk } from "../art/Blender.ts";
import { problem } from "../threads/Conversation.ts";
import { decodePng, encodePng, tile } from "./ImagePng.ts";
import { inspectionViews, ModelFacts, type ModelFile, type ModelInspection } from "./Script.ts";
const decodeFacts = Schema.decodeUnknownSync(Schema.fromJsonString(ModelFacts));
async function localFile(path: string, maxBytes: number) {
  if ((await stat(path)).size > maxBytes) throw problem("Blender output exceeds the size limit.");
  return readFile(path);
}

export async function inspectModel(
  { mime, data }: ModelFile,
  signal?: AbortSignal,
): Promise<ModelInspection> {
  return isolated(
    {
      "runner.py": await readFile(join(sdk, "inspect_model.py")),
      [mime === "model/fbx" ? "model.fbx" : "model.glb"]: Buffer.from(data, "base64"),
    },

    async (directory) => {
      const [facts, ...images] = await Promise.all([
        localFile(join(directory, "facts.json"), 8192),
        ...inspectionViews.map(async (view) =>
          decodePng(await localFile(join(directory, view + ".png"), 2 * 1024 * 1024)),
        ),
      ]);
      const rasters = images.filter((image) => image !== undefined);
      if (rasters.length !== inspectionViews.length)
        throw problem("Blender produced an invalid image of the model.");
      return {
        sheet: encodePng(tile(rasters, 2)).toString("base64"),
        facts: decodeFacts(facts.toString("utf8")),
      };
    },
    signal ?? new AbortController().signal,
  );
}
