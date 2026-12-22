import { createHash, randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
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
import { type AnimationUploadInput, TargetId } from "@rofoundry/contracts/ipc";
import { animationXml } from "@rofoundry/contracts/motion";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { Tool, ToolResult } from "../mcp/Gateway.ts";
import { problem } from "../threads/Conversation.ts";
import { animationSheet } from "./AnimationSheet.ts";
import { playerSetup } from "./GamePlayer.ts";
import { animationMime, type uploadRobloxAsset } from "./RobloxAssets.ts";
import { uploadReceipt } from "./UploadReceipt.ts";
import { type AssetDirectory, readRegularFile, safeDirectory } from "./WorktreeAssetFiles.ts";
import { anyModel, worktreeJsonFiles } from "./WorktreeJsonFiles.ts";

const suffix = ".animation.json";
const filenameHelp =
  "Use a lowercase hyphenated filename such as greeting.animation.json. Avoid reserved Windows device names.";

const folderName = "animations";
const files = worktreeJsonFiles({
  folderName,
  suffix,
  kind: "animation",
  countLabel: "clips",
  filenameHelp,
  decode: decodeAnimation,
  makeEntry: (file, clip) => ({ file, clip }),
});

const { isFilename, maxFilenameLength } = files;
export const { save } = files;

const UploadRecord = Schema.fromJsonString(
  Schema.Struct({
    animationId: TargetId,
    sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  }),
);
const decodeRecord = Schema.decodeUnknownOption(UploadRecord);
/** Sits next to the clip, so it travels with it through Git and Rojo gives the game the ID. */
const recordName = (file: string) => file.slice(0, -suffix.length) + ".roblox.json";

// The digest covers the decoded clip, so line endings and formatting do not matter.
const digest = (clip: AnimationClip) =>
  createHash("sha256").update(JSON.stringify(clip)).digest("hex");

async function readRecord(directory: AssetDirectory | undefined, file: string) {
  const data = directory && (await readRegularFile(directory, recordName(file), 1024));
  if (!data || "error" in data) return undefined;
  return Option.getOrUndefined(decodeRecord(Buffer.from(data.bytes).toString("utf8")));
}

/** Every clip, or only the named one, with its digest and its upload. */
export const list = (folder: string, only?: string) =>
  files.list(folder, only).pipe(
    Effect.flatMap((entries) =>
      Effect.tryPromise({
        try: async () => {
          const directory = await safeDirectory(join(folder, folderName));
          return Promise.all(
            entries.map(async (entry): Promise<AnimationEntry> => {
              if ("error" in entry) return entry;
              const sha256 = digest(entry.clip);
              const record = await readRecord(directory, entry.file);
              if (!record) return { ...entry, sha256 };
              const { animationId } = record;
              return {
                ...entry,
                sha256,
                roblox: { animationId, current: record.sha256 === sha256 },
              };
            }),
          );
        },
        catch: () => problem("Could not read the animations directory."),
      }),
    ),
  );

export const find = (folder: string, file: string) =>
  list(folder, file).pipe(
    Effect.flatMap(([entry]) =>
      entry ? Effect.succeed(entry) : Effect.fail(problem("This animation file is gone.")),
    ),
  );

// Roblox shows at most 50 characters.
const displayName = (name: string) =>
  Array.from(name.trim().replaceAll(/\s+/g, " ")).slice(0, 50).join("").trim();

/** Uploads the exact clip that the creator saw, then records its ID next to the file. */
export const accept = Effect.fn("AnimationFiles.accept")(function* (
  home: string,
  folder: string,
  { projectId, file, sha256, creatorType, creatorId, apiKey, again }: AnimationUploadInput,
  upload: typeof uploadRobloxAsset,
) {
  const entry = yield* find(folder, file);
  if ("error" in entry) return yield* problem(entry.error);
  if (entry.sha256 !== sha256)
    return yield* problem("This animation changed. Look at it again before you accept it.");
  if (entry.roblox?.current) return entry.roblox.animationId;
  const animationId = yield* Effect.tryPromise({
    try: (signal) =>
      upload(
        {
          name: displayName(entry.clip.name),
          mime: animationMime,
          bytes: Buffer.from(animationXml(entry.clip)),
          creatorType,
          creatorId,
          apiKey,
          again,
        },
        uploadReceipt(home, projectId, sha256, { type: creatorType, id: creatorId }),
        signal,
      ),
    catch: (cause) =>
      cause instanceof ThreadError
        ? cause
        : problem("Could not upload this animation. Check Creator Dashboard before retrying."),
  });
  yield* Effect.tryPromise({
    try: async () => {
      const directory = await safeDirectory(join(folder, folderName));
      if (!directory) throw new Error("The animations directory is gone.");
      const path = join(directory.path, recordName(file));
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        const record = JSON.stringify({ animationId, sha256 }, null, 2);
        await writeFile(temporary, `${record}\n`, { flag: "wx" });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
    },
    catch: () =>
      problem(
        `Roblox has this animation as ${animationId}, but its ID could not be saved to animations/${recordName(file)}.`,
      ),
  });
  return animationId;
});

const parameters = {
  file: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxFilenameLength))),
};
const decodeArgs = Schema.decodeUnknownEffect(Schema.Struct(parameters));
const isThreadId = Schema.is(ThreadId);
const failed = (message: string): ToolResult => ({ isError: true, structuredContent: { message } });

const instructions = `Write one Format 1 UTF-8 JSON clip to animations/<slug>${suffix} in this thread. Use a lowercase slug of 1–64 letters and digits separated by single hyphens and avoid Windows device names. Call animation_validate with the basename after writing. It returns eight moments of the clip as an image, left to right then top to bottom, from the front and then from the rig's right side. The rig's left limbs are blue, its right limbs orange, and the dark visor marks the face. Look at it, compare it with what was asked and revise the same file until it holds up. The example shows the format, not the level of finish. Make the motion look better than it. The creator sees that file in Assets → Animations.

${anyModel("animation_validate")}

Choose R6 or R15 to match the game and use the exact joint names listed for that rig. HumanoidRootPart is fixed. Drive Torso on R6 or LowerTorso on R15 to move the body relative to the root. Give each joint at most one track. Untracked parts keep their rest offsets and inherit parent motion.

Each key uses time in seconds and rotation [x,y,z] in degrees about the rest pivot using the neutral parent axes, composed Rx × Ry × Rz. X points right, Y up, and the rig faces −Z. Optional position [x,y,z] in studs defaults to zero and precedes rotation. Each track holds its first and last poses outside its keyed interval. Position interpolates linearly and rotation takes the shortest quaternion path. Add intermediate keys for spins over 180°. Match both endpoint poses for a seamless loop.

Use a nonblank name of up to 80 characters valid in XML 1.0, duration of 0.1–30 seconds and at least one track. Use 1–256 keys per track and up to 2048 keys total. Key times must increase strictly within [0,duration]. Rotation components are limited to ±3600° and position components to ±100 studs. Use finite numbers and only the documented fields. Only position is optional. Files are limited to 256 KiB and the directory to 32 clips and 1024 entries.

The file is also what the game plays. Rojo syncs animations/ to ReplicatedStorage.Animations, and playAnimation("greeting", character) from src/shared/animation.ts plays it on the character's Animator and returns the AnimationTrack. Never copy the keys into game code. On the client, play it on the local player's character. Play it on the server for any other rig. In Studio it plays the file as it is, before any upload.

A clip is finished when the game uses it. Call playAnimation from the feature that the request describes, such as a key, a button, an emote or an attack, and write that feature if it does not exist. If the request does not say when the motion plays, choose the trigger that fits the game and tell the creator which one you chose. Do not ask them where to put it.

Prove the feature in the game before you hand the clip over. Write a scenario that triggers it as a player would, with a press, click, goto or prompt step, and never by calling playAnimation from the scenario. An arrange step can place the client camera first. The camera in the validation result gives the front view as offsets from HumanoidRootPart, whose front is −Z. Check that the track plays on the character's Animator, then add a film step as long as the clip and run playtest. Compare the frames with the image. If playtest cannot run, say that the clip is not proven in the game yet.

Then point the creator to Assets → Animations, say how to trigger the motion in the game, and end your turn. Accept uploads the clip to Roblox, the hub writes its ID to animations/<slug>.roblox.json, and the decision arrives as a message. Never write that file yourself. The published game plays only accepted clips, and only in games that belong to the creator who uploaded them. When you change an accepted clip, the published game keeps the accepted version until the creator accepts again.`;

const player = {
  what: "animations",
  player: "src/shared/animation.ts",
  directory: folderName,
  service: "Animations",
};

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
  template: string,
): Tool {
  return {
    name: "animation_validate",
    description:
      "Validate a JSON clip in this thread's animations directory. Pass only the basename, such as greeting.animation.json, or omit file for the format, R6 and R15 joints, an example and how the game plays it. Returns an image of the clip over time.",
    parameters,
    run: ({ threadId, projectId }, args) =>
      Effect.gen(function* () {
        if (!projectId || !isThreadId(threadId)) return failed("Missing thread credential.");
        const { file } = yield* decodeArgs(args);
        if (file !== undefined && !isFilename(file)) return failed(filenameHelp);
        const { folder } = yield* verified(threadId, projectId);
        if (file === undefined) {
          const setup = yield* Effect.tryPromise({
            try: () => playerSetup(folder, template, player),
            catch: () => problem("Could not read the game's animation player."),
          });
          return {
            structuredContent: {
              instructions,
              joints: animationParts,
              example,
              ...(setup && { setup }),
            },
          };
        }
        const [entry] = yield* list(folder, file);
        if (!entry)
          return failed(
            `No regular animation file named ${file} in this thread's animations directory.`,
          );
        if ("error" in entry)
          return { isError: true, structuredContent: { file, message: entry.error } };
        const { clip, roblox } = entry;
        const { png, times, gridStuds, camera } = yield* Effect.tryPromise({
          try: () => animationSheet(clip),
          catch: () => problem("Could not draw this animation."),
        });
        return {
          structuredContent: {
            file,
            name: clip.name,
            rig: clip.rig,
            duration: clip.duration,
            tracks: clip.tracks.length,
            moments: times,
            gridStuds,
            camera,
            accepted: roblox ?? false,
          },
          images: [{ data: png.toString("base64"), mimeType: "image/png" as const }],
        };
      }).pipe(Effect.catchTag("ThreadError", ({ reason }) => Effect.succeed(failed(reason)))),
  };
}
