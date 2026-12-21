import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, opendir, realpath, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import {
  decodeVfx,
  vfxGuideExample,
  ThreadError,
  ThreadId,
  type ProjectId,
  type VfxEntry,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { Tool, ToolResult } from "../mcp/Gateway.ts";
import { problem } from "../threads/Conversation.ts";

const suffix = ".vfx.json";
const maxBytes = 128 * 1024;
const maxFiles = 32;
const maxEntries = 1024;
const filenameHelp = "Use a lowercase hyphenated filename such as impact-ring.vfx.json.";
const fileChanged = "File changed while it was being read. Try again after saving.";

const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

const isFilename = (file: string) =>
  file.length <= 64 + suffix.length &&
  file.endsWith(suffix) &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*\.vfx\.json$/.test(file) &&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./.test(file);

interface Directory {
  readonly path: string;
  readonly stat: BigIntStats;
}

const sameFile = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;

async function safeDirectory(path: string): Promise<Directory | undefined> {
  try {
    const stat = await lstat(path, { bigint: true });
    if (stat.isDirectory() && relative(path, await realpath(path)) === "") return { path, stat };
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return undefined;
}

async function sameDirectory(directory: Directory) {
  const current = await safeDirectory(directory.path);
  return current !== undefined && sameFile(directory.stat, current.stat);
}

async function read(directory: Directory, file: string): Promise<VfxEntry | undefined> {
  if (!isFilename(file)) return { file, error: filenameHelp };
  const path = join(directory.path, file);
  try {
    const entry = await lstat(path, { bigint: true });
    if (!entry.isFile() || entry.nlink !== 1n || relative(path, await realpath(path)))
      return undefined;
    if (entry.size > maxBytes) return { file, error: "File exceeds 128 KiB." };
    const handle = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile() || before.nlink !== 1n || !sameFile(entry, before)) return undefined;
      if (before.size > maxBytes) return { file, error: "File exceeds 128 KiB." };
      if (!(await sameDirectory(directory))) return { file, error: fileChanged };
      const bytes = Buffer.allocUnsafe(Number(before.size) + 1);
      let length = 0;
      while (length < bytes.length) {
        // eslint-disable-next-line no-await-in-loop -- The previous read determines the offset.
        const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      const after = await handle.stat({ bigint: true });
      if (
        length !== Number(before.size) ||
        after.mtimeNs !== before.mtimeNs ||
        after.ctimeNs !== before.ctimeNs ||
        !(await sameDirectory(directory))
      ) {
        return { file, error: fileChanged };
      }
      try {
        const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length));
        return { file, effect: decodeVfx(source) };
      } catch (cause) {
        return {
          file,
          error: cause instanceof Error ? cause.message.slice(0, 1000) : "Invalid VFX document.",
        };
      }
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (!isMissing(error)) return { file, error: "Could not read this VFX file." };
    return undefined;
  }
}

async function scan(folder: string): Promise<readonly VfxEntry[]> {
  const directory = await safeDirectory(join(folder, "vfx"));
  if (!directory) return [];
  const names: string[] = [];
  let entries = 0;
  try {
    for await (const entry of await opendir(directory.path)) {
      if (++entries > maxEntries) throw problem(`The vfx directory exceeds ${maxEntries} entries.`);
      if (!entry.isFile() || !entry.name.endsWith(suffix)) continue;
      if (names.length === maxFiles)
        throw problem(`The vfx directory exceeds ${maxFiles} effects.`);
      names.push(entry.name);
    }
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  if (!(await sameDirectory(directory))) return [];
  const results: VfxEntry[] = [];
  for (const file of names.toSorted()) {
    // eslint-disable-next-line no-await-in-loop -- Keep each scan to one open file at a time.
    const entry = await read(directory, file);
    if (entry) results.push(entry);
  }
  return results;
}

export const list = (folder: string) =>
  Effect.tryPromise({
    try: () => scan(folder),
    catch: (cause) =>
      cause instanceof ThreadError ? cause : problem("Could not read the vfx directory."),
  });

export const saveVfx = (folder: string, source: string) =>
  Effect.tryPromise({
    try: async () => {
      if (Buffer.byteLength(source) > maxBytes) throw problem("File exceeds 128 KiB.");
      const effect = decodeVfx(source);
      const slug = effect.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 64)
        .replace(/^-|-$/g, "");
      const file = slug + suffix;
      if (!isFilename(file)) throw problem(filenameHelp);
      const path = join(folder, "vfx");
      await mkdir(path, { recursive: true });
      const directory = await safeDirectory(path);
      if (!directory) throw problem("Choose a worktree with a regular vfx directory.");
      const entries = await scan(folder);
      const existing = entries.find((entry) => entry.file === file);
      if (
        existing &&
        "effect" in existing &&
        JSON.stringify(existing.effect) === JSON.stringify(effect)
      )
        return file;
      if (existing)
        throw problem("An edited or different effect already exists at vfx/" + file + ".");
      if (entries.length >= maxFiles) throw problem("The vfx directory is full.");
      if (!(await sameDirectory(directory))) throw problem(fileChanged);
      await writeFile(join(path, file), source, { flag: "wx", mode: 0o600 });
      return file;
    },
    catch: (cause) =>
      cause instanceof ThreadError
        ? cause
        : problem("Could not import VFX. Check the directory and filename."),
  });

const parameters = {
  file: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(64 + suffix.length))),
};
const decodeArgs = Schema.decodeUnknownEffect(Schema.Struct(parameters));
const isThreadId = Schema.is(ThreadId);
const failed = (message: string): ToolResult => ({ isError: true, structuredContent: { message } });
const instructions = `Write one Format 1 JSON effect per vfx/<slug>${suffix} in the thread worktree. Use a lowercase hyphenated slug of up to 64 characters. Run vfx_validate with the basename after writing, then direct the creator to Assets → VFX. Each file is limited to 128 KiB and each effect to 4096 particle births.

Distances are studs, times seconds, angles degrees and +Y is up. Ranges are [min,max]. Sequences contain [normalized age,value] pairs from 0 to 1 in increasing order and interpolate linearly. Colors are #RRGGBB and transparency 0 is opaque. Each layer has a unique name, starts inclusively, and ends exclusively. Optional lightEmission from 0 to 1 blends toward additive rendering. All fields in the example other than lightEmission are required.

Particles emit burst sprites at start, then one every 1/rate seconds until end. Use rate 0 for a burst alone. Spread is the cone half-angle in degrees. Drag counts velocity halvings per second. Texture presets are glow, spark, smoke, ring and disc. Particle size is the sprite diameter.

A beam tapers from width0 at from to width1 at to. Its color and transparency follow the length. A trail's path follows its active interval. Its color, transparency and width run from newest to oldest over its lifetime. Particles and trails can fade after end and are clipped at the effect duration.`;

export function validationTool(
  verified: (id: ThreadId, projectId: ProjectId) => Effect.Effect<{ folder: string }, ThreadError>,
): Tool {
  return {
    name: "vfx_validate",
    description:
      "Validate a VFX JSON file from this thread's vfx directory. Pass only the basename, such as impact-ring.vfx.json, or omit file for the format and an example. The creator can preview the result in Assets → VFX.",
    parameters,
    run: ({ threadId, projectId }, args) =>
      Effect.gen(function* () {
        if (!projectId || !isThreadId(threadId)) return failed("Missing thread credential.");
        const { file } = yield* decodeArgs(args);
        if (file === undefined) {
          return { structuredContent: { instructions, example: vfxGuideExample } };
        }
        if (!isFilename(file)) return failed(filenameHelp);
        const { folder } = yield* verified(threadId, projectId);
        const entry = yield* Effect.tryPromise({
          try: async () => {
            const directory = await safeDirectory(join(folder, "vfx"));
            return directory && read(directory, file);
          },
          catch: () => problem("Could not read the vfx directory."),
        });
        if (!entry)
          return failed(`No regular VFX file named ${file} in this thread's vfx directory.`);
        if ("error" in entry) {
          return { isError: true, structuredContent: { file, message: entry.error } };
        }
        return {
          structuredContent: { file, name: entry.effect.name, layers: entry.effect.layers.length },
        };
      }).pipe(Effect.catchTag("ThreadError", ({ reason }) => Effect.succeed(failed(reason)))),
  };
}
