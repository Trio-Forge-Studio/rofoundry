import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  ArtKind,
  ArtPreset,
  ArtFacts,
  ArtDigest,
  ArtPriority,
  ArtScene,
} from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import { safeDirectory } from "../assets/WorktreeAssetFiles.ts";
import { problem } from "../threads/Conversation.ts";
import { host } from "../wsl/Channel.ts";
import { put, blob } from "./Store.ts";

/** The longest edit script, in characters. */
export const scriptLimit = 1024 * 1024;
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
  priority: Schema.optionalKey(ArtPriority),
  script: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(scriptLimit))),
});
export const Job = Schema.Struct({
  ...BuildOptions.fields,
  source: Schema.optionalKey(binary),
  model: Schema.optionalKey(binary),
  glb: Schema.optionalKey(binary),
  fbx: Schema.optionalKey(binary),
});
export type Job = typeof Job.Type;
/** What the script printed. */
const printed = Schema.String.check(Schema.isMaxLength(16_000));
const Output = Schema.Struct({
  facts: ArtFacts,
  output: printed,
  source: binary,
  preview: binary,
  product: binary,
  sheet: binary,
});
export type Output = typeof Output.Type;
/** The answer to a script that only reads a scene. */
export const Probe = Schema.Struct({ scene: ArtScene, output: printed });
export type Probe = typeof Probe.Type;

const Request = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  probe: Schema.optionalKey(Schema.Boolean),
  ...BuildOptions.fields,
  source: Schema.optionalKey(ArtDigest),
  model: Schema.optionalKey(ArtDigest),
  glb: Schema.optionalKey(ArtDigest),
  fbx: Schema.optionalKey(ArtDigest),
});
const Reply = Schema.Struct({
  facts: ArtFacts,
  output: printed,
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
  blender: {
    build: (job: Job, signal: AbortSignal) => Promise<Output>;
    probe: (job: Job, signal: AbortSignal) => Promise<Probe>;
  },
) {
  const { id, probe, source, model, glb, fbx, ...options } = Schema.decodeUnknownSync(Request)(
    input,
    {
      onExcessProperty: "error",
    },
  );
  const dir = await open(root, id);
  const job = {
    ...options,
    ...(source ? { source: await dir.get(source) } : {}),
    ...(model ? { model: await dir.get(model) } : {}),
    ...(glb ? { glb: await dir.get(glb) } : {}),
    ...(fbx ? { fbx: await dir.get(fbx) } : {}),
  };
  if (probe) return blender.probe(job, signal);
  const result = await blender.build(job, signal);
  signal.throwIfAborted();
  return {
    facts: result.facts,
    output: result.output,
    source: await dir.put(result.source),
    preview: await dir.put(result.preview),
    product: await dir.put(result.product),
    sheet: await dir.put(result.sheet),
  };
}

async function remote<T>(
  job: Job,
  signal: AbortSignal,
  send: (request: typeof Request.Type, dir: Awaited<ReturnType<typeof open>>) => Promise<T>,
): Promise<T> {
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
    return await send(request, dir);
  } finally {
    await rm(path, { recursive: true, force: true, maxRetries: 3 });
  }
}

export const remoteBuild = (job: Job, signal: AbortSignal): Promise<Output> =>
  remote(job, signal, async (request, dir) => {
    const reply = await host(Reply, "artBuild", [request], undefined, undefined, signal);
    return {
      facts: reply.facts,
      output: reply.output,
      source: await dir.get(reply.source),
      preview: await dir.get(reply.preview),
      product: await dir.get(reply.product),
      sheet: await dir.get(reply.sheet),
    };
  });

export const remoteProbe = (job: Job, signal: AbortSignal): Promise<Probe> =>
  remote(job, signal, (request) =>
    host(Probe, "artBuild", [{ ...request, probe: true }], undefined, undefined, signal),
  );
