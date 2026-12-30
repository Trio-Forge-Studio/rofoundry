import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, rename, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  ArtKind,
  ArtPreset,
  ArtSlug,
  ArtDigest,
  ArtFacts,
  ArtPriority,
  type ArtEntry,
  type ArtRow,
} from "@rofoundry/contracts";
import { TargetId } from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { problem } from "../threads/Conversation.ts";
import {
  readRegularFile,
  safeDirectory,
  sameDirectory,
  type AssetDirectory,
} from "../assets/WorktreeAssetFiles.ts";
import { studioModel } from "./Glb.ts";
import type { Output } from "./Transfer.ts";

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
  priority: Schema.optionalKey(ArtPriority),
  /** The source of the model that a clip was made on, and the slug of that model. */
  model: Schema.optionalKey(ArtDigest),
  modelFile: Schema.optionalKey(ArtSlug),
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
  priority: Schema.optionalKey(ArtPriority),
  model: Schema.optionalKey(ArtDigest),
  modelFile: Schema.optionalKey(ArtSlug),
  imported: Schema.optionalKey(Schema.Boolean),
  rig: ArtFacts.fields.rig,
});
export type Draft = typeof Draft.Type;
const RecordId = Schema.fromJsonString(
  Schema.Struct({
    sha256: ArtDigest,
    animationId: Schema.optionalKey(TargetId),
    modelId: Schema.optionalKey(TargetId),
  }),
);
/** The upload that `<kind>s/<slug>.roblox.json` records. */
export function uploaded(kind: Revision["kind"], data: Buffer | undefined) {
  if (!data) return undefined;
  const { sha256, animationId, modelId } = Schema.decodeSync(RecordId)(data.toString());
  const id = kind === "animation" ? animationId : modelId;
  return id === undefined ? undefined : { id, sha256 };
}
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
    // An earlier revision can come in as the draft. Its own facts stay behind.
    ...Schema.decodeSync(Draft)(draft),
    ...output.facts,
    version: 1,
    source,
    preview,
    product,
    sheet,
  });
}
const decode = Schema.decodeSync(Schema.fromJsonString(Schema.Union([Revision, Draft])));
export const manifestLimit = 1024 * 1024;
export function parse(file: string, data: Buffer): Revision | Draft {
  let item;
  try {
    item = decode(data.toString(), { onExcessProperty: "error" });
  } catch {
    throw problem(
      `art/${file}.json is not a valid art manifest. Restore it from Git or remove the asset with art_delete.`,
    );
  }
  if (item.file !== file) throw problem(`art/${file}.json describes another asset.`);
  return item;
}
export async function load(
  dir: AssetDirectory,
  file: string,
): Promise<Revision | Draft | undefined> {
  const data = await read(dir, slug(file) + ".json", manifestLimit);
  return data && parse(file, data);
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
  const dir = await safeDirectory(join(folder, rev.kind + "s"));
  const record = uploaded(rev.kind, dir && (await read(dir, rev.file + ".roblox.json", 2048)));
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
    ...(rev.priority ? { priority: rev.priority } : {}),
    ...(rev.markers ? { markers: rev.markers } : {}),
    sha256,
    ...(rev.imported ? { imported: true } : {}),
    ...(rev.modelFile ? { model: rev.modelFile } : {}),
    ...(record ? { roblox: { id: record.id, current: record.sha256 === sha256 } } : {}),
  };
}
type Row<T> = { file: string; item: T } | { file: string; error: string };
async function settle<T>(file: string, run: () => Promise<T>): Promise<Row<T>> {
  try {
    return { file, item: await run() };
  } catch (error) {
    return {
      file,
      error: error instanceof Error ? error.message.slice(0, 500) : "Cannot read it.",
    };
  }
}
/** Reads every manifest. One that nobody can read does not hide the others. */
export async function manifests(folder: string): Promise<Row<Revision | Draft>[]> {
  const dir = await safeDirectory(join(folder, "art"));
  if (!dir) return [];
  const files = (await readdir(dir.path))
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -5))
    .filter(valid);
  return Promise.all(
    files.toSorted().map((file) =>
      settle(file, async () => {
        const item = await load(dir, file);
        if (!item) throw problem(`art/${file}.json is not a regular file.`);
        return item;
      }),
    ),
  );
}

export async function catalog(folder: string): Promise<ArtRow[]> {
  const rows = await Promise.all(
    (await manifests(folder)).map(async (row): Promise<ArtRow | undefined> => {
      if ("error" in row) return row;
      const { file, item } = row;
      if (!("source" in item)) return undefined;
      const result = await settle(file, () => entry(folder, item));
      return "error" in result ? result : result.item;
    }),
  );
  return rows.filter((row) => row !== undefined);
}

const stored = /^([a-f0-9]{64})\.(?:blend|glb|fbx|rbxmx|png)$/;
/** Removes the files of replaced revisions. Git keeps the ones that were committed. */
export async function prune(folder: string) {
  const rows = await manifests(folder);
  const used = new Set<string>();
  for (const row of rows) {
    // An unreadable manifest can still need its files.
    if ("error" in row) return;
    const { item } = row;
    if (item.model) used.add(item.model);
    if ("source" in item)
      for (const id of [item.source, item.preview, item.product, item.sheet]) used.add(id);
  }
  const dir = await safeDirectory(join(folder, "art"));
  if (!dir) return;
  await Promise.all(
    (await readdir(dir.path)).map(async (name) => {
      const id = stored.exec(name)?.[1];
      if (id && !used.has(id)) await rm(join(dir.path, name), { force: true });
    }),
  );
}

/** Deletes a manifest with everything that the game reads from it. */
export async function remove(folder: string, file: string) {
  const dir = await directory(folder, "art");
  await rm(join(dir.path, slug(file) + ".json"), { force: true });
  await Promise.all(
    ["models", "animations"].map(async (name) => {
      const target = await safeDirectory(join(folder, name));
      if (!target) return;
      await Promise.all(
        [".roblox.json", ...(name === "models" ? [".draft.json"] : [".rbxmx"])].map((suffix) =>
          rm(join(target.path, file + suffix), { force: true }),
        ),
      );
    }),
  );
  await prune(folder);
}

async function startsWith(dir: AssetDirectory, file: string, text: string) {
  const handle = await open(join(dir.path, file), "r").catch(() => undefined);
  if (!handle) return false;
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(text.length), 0, text.length, 0);
    return buffer.toString("latin1", 0, bytesRead) === text;
  } finally {
    await handle.close();
  }
}
// Change it with the format of studioModel, so that every worktree writes its files again.
const DRAFT_FORMAT = 1;
const generated = { model: "*.draft.json", animation: "*.rbxmx" };
async function ignored(folder: string, kind: Revision["kind"]) {
  const dir = await directory(folder, kind + "s");
  if (!(await read(dir, ".gitignore", 64 * 1024)))
    await atomic(dir, ".gitignore", generated[kind] + "\n");
  return dir;
}
const syncing = new Map<string, Promise<string[]>>();
/**
 * Writes the files that the loaders read in Studio, from the revisions in `art/`. Git ignores them,
 * so a new worktree gets them here. Returns what Studio cannot load.
 */
export function sync(folder: string): Promise<string[]> {
  // Windows refuses two renames to the same file at once, and a build can sync beside a tool.
  const next = (syncing.get(folder) ?? Promise.resolve([])).then(
    () => write(folder),
    () => write(folder),
  );
  syncing.set(folder, next);
  const settled = () => {
    if (syncing.get(folder) === next) syncing.delete(folder);
  };
  next.then(settled, settled);
  return next;
}
async function write(folder: string): Promise<string[]> {
  const rows = await manifests(folder);
  const folders: { [kind in Revision["kind"]]?: Promise<AssetDirectory> } = {};
  const target = (kind: Revision["kind"]) => (folders[kind] ??= ignored(folder, kind));
  const problems = await Promise.all(
    rows.map(async (row) => {
      if ("error" in row) return row.error;
      const { file, item } = row;
      if (!("source" in item)) return undefined;
      const result = await settle(file, async () => {
        const art = await directory(folder, "art");
        if (item.kind === "animation") {
          const dir = await target("animation");
          const current = await read(dir, file + ".rbxmx", 32 * 1024 * 1024).catch(() => undefined);
          if (!current || digest(current) !== item.product)
            await atomic(dir, file + ".rbxmx", await blob(art, item.product, ".rbxmx"));
          return;
        }
        const dir = await target("model");
        const head = `{"source":"${DRAFT_FORMAT}-${item.preview}",`;
        if (await startsWith(dir, file + ".draft.json", head)) return;
        const model = JSON.stringify(studioModel(await blob(art, item.preview, ".glb")));
        await atomic(dir, file + ".draft.json", head + model.slice(1));
      });
      return "error" in result ? `Studio cannot load ${file}: ${result.error}` : undefined;
    }),
  );
  const models = await safeDirectory(join(folder, "models"));
  if (models) {
    const known = new Set(rows.map((row) => row.file + ".draft.json"));
    await Promise.all(
      (await readdir(models.path)).map(async (name) => {
        if (name.endsWith(".draft.json") && !known.has(name))
          await rm(join(models.path, name), { force: true });
      }),
    );
  }
  return problems.filter((text) => text !== undefined);
}
/** Runs `sync` for a build. Art that cannot be read must not stop the rest of the game. */
export const syncArt = (folder: string) =>
  Effect.promise(() =>
    sync(folder).catch(() => ["Could not prepare the models and animations for Studio."]),
  );
