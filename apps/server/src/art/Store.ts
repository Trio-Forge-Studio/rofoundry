import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, rename, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  ArtKind,
  ArtPreset,
  ArtSlug,
  ArtDigest,
  ArtFacts,
  type ArtEntry,
} from "@rofoundry/contracts";
import { TargetId } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";
import { problem } from "../threads/Conversation.ts";
import {
  readRegularFile,
  safeDirectory,
  sameDirectory,
  type AssetDirectory,
} from "../assets/WorktreeAssetFiles.ts";
import type { Output } from "./Blender.ts";

const Files = Schema.Struct({
  source: ArtDigest,
  preview: ArtDigest,
  product: ArtDigest,
  sheet: ArtDigest,
});
const Revision = Schema.Struct({
  ...ArtFacts.fields,
  ...Files.fields,
  file: ArtSlug,
  kind: ArtKind,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(80)),
  preset: ArtPreset,
  loop: Schema.Boolean,
  model: Schema.optionalKey(ArtDigest),
  imported: Schema.optionalKey(Schema.Boolean),
  version: Schema.Literal(1),
});
export type Revision = typeof Revision.Type;
export const Draft = Schema.Struct({
  file: ArtSlug,
  kind: ArtKind,
  preset: ArtPreset,
  name: Revision.fields.name,
  loop: Schema.Boolean,
  model: Schema.optionalKey(ArtDigest),
  imported: Schema.optionalKey(Schema.Boolean),
  rig: ArtFacts.fields.rig,
});
export type Draft = typeof Draft.Type;
const RecordId = Schema.Struct({
  sha256: ArtDigest,
  animationId: Schema.optionalKey(TargetId),
  modelId: Schema.optionalKey(TargetId),
});
export const digest = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
export const version = (rev: Revision) => digest(JSON.stringify(Schema.decodeSync(Revision)(rev)));
export const slug = Schema.decodeSync(ArtSlug);
const valid = Schema.is(ArtSlug);
export async function directory(folder: string, name: string) {
  const path = join(folder, name);
  await mkdir(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "EEXIST") throw e;
  });
  const dir = await safeDirectory(path);
  if (!dir) throw problem("Unusable art directory.");
  return dir;
}
export async function read(dir: AssetDirectory, file: string, limit: number) {
  const result = await readRegularFile(dir, file, limit);
  if (result && "error" in result) throw problem(result.error);
  return result && Buffer.from(result.bytes);
}
export async function atomic(dir: AssetDirectory, file: string, data: Buffer | string) {
  if (!(await sameDirectory(dir))) throw problem("The art folder moved.");
  const path = join(dir.path, file);
  const temp = join(dir.path, randomUUID() + ".tmp");
  try {
    await writeFile(temp, data, { flag: "wx" });
    if (!(await sameDirectory(dir))) throw problem("The art folder moved.");
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
export async function blob(dir: AssetDirectory, id: string, suffix: string) {
  const data = await read(dir, Schema.decodeSync(ArtDigest)(id) + suffix, 96 * 1024 * 1024);
  if (!data || digest(data) !== id) throw problem("Missing or modified art file: " + id + suffix);
  return data;
}
export async function put(dir: AssetDirectory, base64: string, suffix: string) {
  const data = Buffer.from(base64, "base64"),
    id = digest(data);
  await atomic(dir, id + suffix, data);
  return id;
}
export const extension = (kind: Revision["kind"]) => (kind === "animation" ? ".rbxmx" : ".fbx");
export async function save(dir: AssetDirectory, draft: Draft, output: Output): Promise<Revision> {
  if (
    (draft.rig !== "Custom" &&
      !(draft.kind === "model" && draft.preset === "Custom") &&
      draft.rig !== output.facts.rig) ||
    (draft.kind === "animation" && output.facts.rig === "Static")
  )
    throw problem("The Blender skeleton does not match " + draft.rig);
  const [source, preview, product, sheet] = await Promise.all([
    put(dir, output.source, ".blend"),
    put(dir, output.preview, ".glb"),
    put(dir, output.product, extension(draft.kind)),
    put(dir, output.sheet, ".png"),
  ]);
  return Schema.decodeSync(Revision)({
    ...draft,
    ...output.facts,
    version: 1,
    source,
    preview,
    product,
    sheet,
  });
}
const decode = Schema.decodeSync(Schema.fromJsonString(Schema.Union([Revision, Draft])));
export async function load(
  dir: AssetDirectory,
  file: string,
): Promise<Revision | Draft | undefined> {
  const data = await read(dir, slug(file) + ".json", 128 * 1024);
  if (!data) return undefined;
  const item = decode(data.toString(), { onExcessProperty: "error" });
  if (item.file !== file) throw problem("Mismatched asset name.");
  return item;
}
export async function revision(dir: AssetDirectory, file: string, expected?: string) {
  const item = await load(dir, file);
  if (!item || !("source" in item)) throw problem("Build the asset first.");
  if (expected !== undefined && version(item) !== expected)
    throw problem("This revision changed. Review it again.");
  return item;
}
export async function entry(folder: string, rev: Revision): Promise<ArtEntry> {
  const sha256 = version(rev);
  const marker = await read(await directory(folder, "art"), rev.file + ".submitted", 128);
  const dir = await safeDirectory(join(folder, rev.kind + "s"));
  const data = dir && (await read(dir, rev.file + ".roblox.json", 2048));
  const record = data && Schema.decodeSync(Schema.fromJsonString(RecordId))(data.toString());
  const id = rev.kind === "animation" ? record?.animationId : record?.modelId;
  const { file, kind, name, rig, joints, duration, loop } = rev;
  return {
    file,
    kind,
    name,
    rig,
    joints,
    ...(rev.motion ? { motion: rev.motion } : {}),
    duration,
    loop,
    sha256,
    ...(rev.imported ? { imported: true } : {}),
    submitted: marker?.toString() === sha256,
    ...(id && record ? { roblox: { id, current: record.sha256 === sha256 } } : {}),
  };
}
export async function manifests(folder: string) {
  const dir = await safeDirectory(join(folder, "art"));
  if (!dir) return [];
  const names = (await readdir(dir.path)).filter(
    (name) => name.endsWith(".json") && valid(name.slice(0, -5)),
  );
  if (names.length > 256) throw problem("Project exceeds 256 art assets.");
  const rows = await Promise.all(names.toSorted().map((name) => load(dir, name.slice(0, -5))));
  return rows.filter((x) => x !== undefined);
}

export async function catalog(folder: string) {
  const assets = await manifests(folder);
  return Promise.all(
    assets.filter((item): item is Revision => "source" in item).map((item) => entry(folder, item)),
  );
}
