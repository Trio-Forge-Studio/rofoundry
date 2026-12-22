import { mkdir, opendir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
import { vfxSheet } from "./VfxSheet.ts";
import {
  fileChanged,
  isMissing,
  readRegularFile,
  safeDirectory,
  sameDirectory,
  type AssetDirectory,
} from "./WorktreeAssetFiles.ts";

const suffix = ".vfx.json";
const maxBytes = 128 * 1024;
const maxFiles = 32;
const maxEntries = 1024;
const filenameHelp = "Use a lowercase hyphenated filename such as impact-ring.vfx.json.";

const isFilename = (file: string) =>
  file.length <= 64 + suffix.length &&
  file.endsWith(suffix) &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*\.vfx\.json$/.test(file) &&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./.test(file);

async function read(directory: AssetDirectory, file: string): Promise<VfxEntry | undefined> {
  if (!isFilename(file)) return { file, error: filenameHelp };
  try {
    const data = await readRegularFile(directory, file, maxBytes);
    if (!data) return undefined;
    if ("error" in data) return { file, error: data.error };
    try {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(data.bytes);
      return { file, effect: decodeVfx(source) };
    } catch (cause) {
      return {
        file,
        error: cause instanceof Error ? cause.message.slice(0, 1000) : "Invalid VFX document.",
      };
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
const instructions = `Write one Format 1 JSON effect per vfx/<slug>${suffix} in the thread worktree. Use a lowercase hyphenated slug of up to 64 characters. Run vfx_validate with the basename after writing. It returns the effect as an image: moments from start to end, left to right then top to bottom, above a ground grid. Look at it, compare it with what was asked and revise the file until it holds up. The creator sees the same file in Assets → VFX. Each file is limited to 128 KiB and each effect to 4096 particle births.

Distances are studs, times seconds, angles degrees and +Y is up. Ranges are [min,max]. Sequences contain 2 to 20 [normalized age,value] pairs from 0 to 1 in increasing order and interpolate linearly. A trail path takes up to 128. Colors are #RRGGBB and transparency 0 is opaque. Each layer has a unique name, starts inclusively, and ends exclusively. Optional lightEmission from 0 to 1 blends toward additive rendering. All fields in the example other than lightEmission are required.

Particles emit burst sprites at start, then one every 1/rate seconds until end. Use rate 0 for a burst alone. Rate goes up to 400, and phones show at most 100 per second from one emitter. Spread is the cone half-angle in degrees. Drag counts velocity halvings per second. Texture presets are glow, spark, smoke, ring and disc. Particle size is the sprite diameter.

A beam tapers from width0 at from to width1 at to. Its color and transparency follow the length. A trail's path follows its active interval. Its color, transparency and width run from newest to oldest over its lifetime. Particles and trails can fade after end and are clipped at the effect duration.

The file is also what the game plays. Rojo syncs vfx/ to ReplicatedStorage.Vfx, and playVfx("impact-ring", position) from src/shared/vfx.ts builds the Roblox emitters, beams and trails from it. Pass a Vector3, or a CFrame to turn the effect. Call it on the client from the game code that should trigger the effect, and never copy the numbers into game code. Then prove it in the game: write a scenario whose arrange step places the client camera and calls playVfx after a short task.delay, follow it with a film step as long as the effect, and run playtest. The camera in the validation result gives the preview's view as offsets from the effect. Compare the frames that playtest returns with the preview. Filming slows Studio to about 15 frames per second, so fast trails look more angular there than in play.`;

const playerFile = "src/shared/vfx.ts";

/** A game made before effects synced gets the player and its Rojo mapping with the guide. */
async function setup(folder: string, template: string) {
  const [player, project] = await Promise.all(
    [playerFile, "default.project.json"].map((file) =>
      readFile(join(folder, file), "utf8").catch(() => ""),
    ),
  );
  const mapped = /"\$path"\s*:\s*"vfx"/.test(project!);
  if (player && mapped) return undefined;
  return {
    note: "This game cannot play effects yet. Make these changes first. Keep an empty vfx/.gitkeep so the folder always exists.",
    ...(!player && {
      file: playerFile,
      source: await readFile(join(template, playerFile), "utf8"),
    }),
    ...(!mapped && {
      project: 'In default.project.json, add "Vfx": { "$path": "vfx" } under ReplicatedStorage.',
    }),
  };
}

export function validationTool(
  verified: (id: ThreadId, projectId: ProjectId) => Effect.Effect<{ folder: string }, ThreadError>,
  template: string,
): Tool {
  return {
    name: "vfx_validate",
    description:
      "Validate a VFX JSON file from this thread's vfx directory. Pass only the basename, such as impact-ring.vfx.json, or omit file for the format, an example and how the game plays it. Returns an image of the effect over time.",
    parameters,
    run: ({ threadId, projectId }, args) =>
      Effect.gen(function* () {
        if (!projectId || !isThreadId(threadId)) return failed("Missing thread credential.");
        const { file } = yield* decodeArgs(args);
        if (file !== undefined && !isFilename(file)) return failed(filenameHelp);
        const { folder } = yield* verified(threadId, projectId);
        if (file === undefined) {
          const missing = yield* Effect.tryPromise({
            try: () => setup(folder, template),
            catch: () => problem("Could not read the game's effect player."),
          });
          return {
            structuredContent: {
              instructions,
              example: vfxGuideExample,
              ...(missing && { setup: missing }),
            },
          };
        }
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
        const { effect } = entry;
        const { png, times, gridStuds, camera } = yield* Effect.tryPromise({
          try: () => vfxSheet(effect),
          catch: () => problem("Could not draw this effect."),
        });
        return {
          structuredContent: {
            file,
            name: effect.name,
            layers: effect.layers.length,
            moments: times,
            gridStuds,
            camera,
          },
          images: [{ data: png.toString("base64"), mimeType: "image/png" as const }],
        };
      }).pipe(Effect.catchTag("ThreadError", ({ reason }) => Effect.succeed(failed(reason)))),
  };
}
