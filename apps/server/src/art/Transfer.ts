import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { ArtKind, ArtPreset, ArtFacts, ArtDigest } from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import { safeDirectory } from "../assets/WorktreeAssetFiles.ts";
import { problem } from "../threads/Conversation.ts";
import { host } from "../wsl/Channel.ts";
import { put, blob } from "./Store.ts";

const binary = Schema.NonEmptyString.check(
  Schema.isMaxLength(128 * 1024 * 1024),
  Schema.isBase64(),
);
export const BuildOptions = Schema.Struct({
  kind: ArtKind,
  preset: ArtPreset,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(80)),
  loop: Schema.Boolean,
  seed: Schema.Int,
  script: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(128 * 1024))),
});
export const Job = Schema.Struct({
  ...BuildOptions.fields,
  source: Schema.optionalKey(binary),
  model: Schema.optionalKey(binary),
  glb: Schema.optionalKey(binary),
  fbx: Schema.optionalKey(binary),
});
export type Job = typeof Job.Type;
const Output = Schema.Struct({
  facts: ArtFacts,
  source: binary,
  preview: binary,
  product: binary,
  sheet: binary,
});
export type Output = typeof Output.Type;

const Request = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  ...BuildOptions.fields,
  source: Schema.optionalKey(ArtDigest),
  model: Schema.optionalKey(ArtDigest),
  glb: Schema.optionalKey(ArtDigest),
  fbx: Schema.optionalKey(ArtDigest),
});
const Reply = Schema.Struct({
  facts: ArtFacts,
  source: ArtDigest,
  preview: ArtDigest,
  product: ArtDigest,
  sheet: ArtDigest,
});
async function open(root: string, id: string) {
  const dir = await safeDirectory(join(root, id));
  if (!dir) throw problem("Blender transfer directory unavailable.");
  return {
    put: (data: string) => put(dir, data, ".bin"),
    get: async (digest: string) => (await blob(dir, digest, ".bin")).toString("base64"),
  };
}

export async function receiveBuild(
  root: string,
  input: unknown,
  signal: AbortSignal,
  render: (job: Job, signal: AbortSignal) => Promise<Output>,
) {
  const { id, source, model, glb, fbx, ...options } = Schema.decodeUnknownSync(Request)(input, {
    onExcessProperty: "error",
  });
  const dir = await open(root, id);
  const result = await render(
    {
      ...options,
      ...(source ? { source: await dir.get(source) } : {}),
      ...(model ? { model: await dir.get(model) } : {}),
      ...(glb ? { glb: await dir.get(glb) } : {}),
      ...(fbx ? { fbx: await dir.get(fbx) } : {}),
    },
    signal,
  );
  signal.throwIfAborted();
  return {
    facts: result.facts,
    source: await dir.put(result.source),
    preview: await dir.put(result.preview),
    product: await dir.put(result.product),
    sheet: await dir.put(result.sheet),
  };
}

export async function remoteBuild(job: Job, signal: AbortSignal): Promise<Output> {
  const root = process.env.ROFOUNDRY_ART_TRANSFER;
  if (!root) throw problem("Missing Windows transfer directory.");
  signal.throwIfAborted();
  const id = randomUUID();
  const path = join(root, id);
  await mkdir(path);
  try {
    const dir = await open(root, id);
    const { source, model, glb, fbx, ...options } = job;
    const request = {
      id,
      ...options,
      ...(source ? { source: await dir.put(source) } : {}),
      ...(model ? { model: await dir.put(model) } : {}),
      ...(glb ? { glb: await dir.put(glb) } : {}),
      ...(fbx ? { fbx: await dir.put(fbx) } : {}),
    } satisfies typeof Request.Type;
    const reply = await host(Reply, "artBuild", [request], undefined, undefined, signal);
    return {
      facts: reply.facts,
      source: await dir.get(reply.source),
      preview: await dir.get(reply.preview),
      product: await dir.get(reply.product),
      sheet: await dir.get(reply.sheet),
    };
  } finally {
    await rm(path, { recursive: true, force: true, maxRetries: 3 });
  }
}
