import { opendir } from "node:fs/promises";
import { join } from "node:path";
import {
  animationParts,
  decodeAnimation,
  ThreadError,
  ThreadId,
  type AnimationClip,
  type AnimationEntry,
  type ProjectId,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { Tool, ToolResult } from "../mcp/Gateway.ts";
import { problem } from "../threads/Conversation.ts";
import {
  isMissing,
  readRegularFile,
  regularFile,
  safeDirectory,
  sameDirectory,
  type AssetDirectory,
} from "./WorktreeAssetFiles.ts";

const suffix = ".animation.json";
const maxBytes = 256 * 1024;
const maxClips = 32;
const maxEntries = 1024;
const maxFilenameLength = 64 + suffix.length;
const filenameHelp =
  "Use a lowercase hyphenated filename such as greeting.animation.json. Avoid reserved Windows device names.";

const isFilename = (file: string) =>
  file.length <= maxFilenameLength &&
  file.endsWith(suffix) &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*\.animation\.json$/.test(file) &&
  !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./.test(file);

async function read(directory: AssetDirectory, file: string): Promise<AnimationEntry | undefined> {
  if (!isFilename(file)) return { file, error: filenameHelp };
  try {
    const data = await readRegularFile(directory, file, maxBytes);
    if (!data) return undefined;
    if ("error" in data) return { file, error: data.error };
    try {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(data.bytes);
      return { file, clip: decodeAnimation(source) };
    } catch (cause) {
      return {
        file,
        error:
          cause instanceof Error ? cause.message.slice(0, 1000) : "Invalid animation document.",
      };
    }
  } catch (error) {
    if (!isMissing(error)) return { file, error: "Could not read this animation file." };
    return undefined;
  }
}

async function scan(folder: string, requested?: string): Promise<readonly AnimationEntry[]> {
  const directory = await safeDirectory(join(folder, "animations"));
  if (!directory) return [];
  const names: string[] = [];
  let entries = 0;
  try {
    for await (const entry of await opendir(directory.path)) {
      if (++entries > maxEntries)
        throw problem(`The animations directory exceeds ${maxEntries} entries.`);
      if (!entry.isFile() || !entry.name.endsWith(suffix)) continue;
      if (!(await regularFile(join(directory.path, entry.name)))) continue;
      if (names.length === maxClips)
        throw problem(`The animations directory exceeds ${maxClips} clips.`);
      names.push(entry.name);
    }
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  if (!(await sameDirectory(directory))) return [];
  const selected =
    requested === undefined ? names.toSorted() : names.filter((file) => file === requested);
  const results: AnimationEntry[] = [];
  for (const file of selected) {
    // eslint-disable-next-line no-await-in-loop -- Keep each scan to one open file at a time.
    const entry = await read(directory, file);
    if (entry) results.push(entry);
  }
  return results;
}

export const list = (folder: string, file?: string) =>
  Effect.tryPromise({
    try: () => scan(folder, file),
    catch: (cause) =>
      cause instanceof ThreadError ? cause : problem("Could not read the animations directory."),
  });

const parameters = {
  file: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxFilenameLength))),
};
const decodeArgs = Schema.decodeUnknownEffect(Schema.Struct(parameters));
const isThreadId = Schema.is(ThreadId);
const failed = (message: string): ToolResult => ({ isError: true, structuredContent: { message } });

const instructions = `Write one Format 1 UTF-8 JSON clip to animations/<slug>${suffix} in this thread. Use a lowercase slug of 1–64 letters and digits separated by single hyphens and avoid Windows device names. Call animation_validate with the basename. Fix any errors and point the creator to Assets → Animations for this thread. Revise the same file when iterating.

Choose R6 or R15 to match the game and use the exact joint names listed for that rig. HumanoidRootPart is fixed. Drive Torso on R6 or LowerTorso on R15 to move the body relative to the root. Give each joint at most one track. Untracked parts keep their rest offsets and inherit parent motion.

Each key uses time in seconds and rotation [x,y,z] in degrees about the rest pivot using the neutral parent axes, composed Rx × Ry × Rz. X points right, Y up, and the rig faces −Z. Optional position [x,y,z] in studs defaults to zero and precedes rotation. Each track holds its first and last poses outside its keyed interval. Position interpolates linearly and rotation takes the shortest quaternion path. Add intermediate keys for spins over 180°. Match both endpoint poses for a seamless loop.

Use a nonblank name of up to 80 characters valid in XML 1.0, duration of 0.1–30 seconds and at least one track. Use 1–256 keys per track and up to 2048 keys total. Key times must increase strictly within [0,duration]. Rotation components are limited to ±3600° and position components to ±100 studs. Use finite numbers and only the documented fields. Only position is optional. Files are limited to 256 KiB and the directory to 32 clips and 1024 entries.

The creator can preview the clip locally and export a KeyframeSequence for inspection on a matching rig in Studio.`;

const example: AnimationClip = {
  version: 1,
  name: "Greeting",
  rig: "R15",
  duration: 1,
  loop: false,
  tracks: [
    {
      joint: "RightUpperArm",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 0.5, rotation: [20, 0, 115] },
        { time: 1, rotation: [0, 0, 0] },
      ],
    },
  ],
};

export function validationTool(
  verified: (id: ThreadId, projectId: ProjectId) => Effect.Effect<{ folder: string }, ThreadError>,
): Tool {
  return {
    name: "animation_validate",
    description:
      "Validate a JSON clip in this thread's animations directory. Pass only the basename, such as greeting.animation.json, or omit file for the format, R6 and R15 joints, and a working example.",
    parameters,
    run: ({ threadId, projectId }, args) =>
      Effect.gen(function* () {
        if (!projectId || !isThreadId(threadId)) return failed("Missing thread credential.");
        const { file } = yield* decodeArgs(args);
        if (file === undefined) {
          return { structuredContent: { instructions, joints: animationParts, example } };
        }
        if (!isFilename(file)) return failed(filenameHelp);
        const { folder } = yield* verified(threadId, projectId);
        const [entry] = yield* list(folder, file);
        if (!entry)
          return failed(
            `No regular animation file named ${file} in this thread's animations directory.`,
          );
        if ("error" in entry)
          return { isError: true, structuredContent: { file, message: entry.error } };
        const { name, rig, duration, tracks } = entry.clip;
        return { structuredContent: { file, name, rig, duration, tracks: tracks.length } };
      }).pipe(Effect.catchTag("ThreadError", ({ reason }) => Effect.succeed(failed(reason)))),
  };
}
