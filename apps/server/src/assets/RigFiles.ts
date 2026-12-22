import {
  decodeRig,
  ThreadId,
  type ProjectId,
  type RigModel,
  type ThreadError,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { Tool, ToolResult } from "../mcp/Gateway.ts";
import { anyModel, worktreeJsonFiles } from "./WorktreeJsonFiles.ts";

const filenameHelp =
  "Use a lowercase hyphenated filename such as beacon.rig.json. Avoid reserved Windows device names.";

const { isFilename, list, save, maxFilenameLength } = worktreeJsonFiles({
  folderName: "rigs",
  suffix: ".rig.json",
  kind: "rig",
  countLabel: "rigs",
  filenameHelp,
  decode: decodeRig,
  makeEntry: (file, model) => ({ file, model }),
});

export { list, save };

const parameters = {
  file: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(maxFilenameLength))),
};
const decodeArgs = Schema.decodeUnknownEffect(Schema.Struct(parameters));
const isThreadId = Schema.is(ThreadId);
const failed = (message: string): ToolResult => ({ isError: true, structuredContent: { message } });

const instructions = `Write one Format 1 UTF-8 JSON model to rigs/<slug>.rig.json in this thread. Use a lowercase slug of 1–64 letters and digits separated by single hyphens and avoid Windows device names. Call rig_validate with the basename. Fix errors, then point the creator to Assets → Rigs for this thread. Revise the same file when iterating. The example shows the format, not the level of finish. Make the model and its motions look better than it.

${anyModel("rig_validate")}

Use the fields in the example. Give the model and each clip a nonblank XML 1.0 display name of up to 80 characters. Place the invisible HumanoidRootPart at [0,rootHeight,0] with rootHeight between 0 and 100. List 1–48 joints with parents first. Use HumanoidRootPart or an earlier joint as the parent. Joint names are unique, start with an ASCII letter and contain up to 40 ASCII letters, digits or underscores. Reserve HumanoidRootPart. Design the silhouette first and put the joints at the hinges.

Use studs with +X right, +Y up and −Z forward. All vectors have three finite components. Each joint starts at its offset from the parent pivot, then applies the key position and rotation. Each part's position and rotation are relative to its joint pivot. Rotations use degrees in XYZ order (Rx × Ry × Rz). Offsets and positions are limited to ±100 studs and rotation components to ±3600°. Omitted part rotation and key position default to zero.

Give each joint zero or more parts, with 1–192 parts total. Each size component is 0.05–100. Choose Block, Ball with equal diameters, or Cylinder along X with equal Y and Z. Give each part a #RRGGBB color. Optional material is SmoothPlastic (default), Metal, Wood, Slate or Neon.

Start with clips: [] to inspect the bind pose, then add up to 12 uniquely named clips. Give each clip a duration of 0.1–30 seconds, a boolean loop, and 1–48 tracks targeting distinct existing joints. Use 1–256 keys per track and up to 2048 keys across the model. Key times in seconds increase strictly within [0,duration]. Each track holds its first and last poses outside its keyed interval. Position interpolates linearly and rotation takes the shortest quaternion path. Add intermediate keys for spins over 180° and match endpoint poses for a seamless loop. Untracked joints keep their rest offsets and inherit parent motion. The bind pose omits all key transforms.

Use only the documented fields. Each file is limited to 256 KiB and the directory to 32 rigs and 1024 entries. Only direct regular files in this thread's rigs directory are eligible. The creator can preview the bind pose and each motion, then download the model and motions together for inspection in Studio.`;

const example: RigModel = {
  version: 1,
  name: "Beacon",
  rootHeight: 0,
  joints: [
    {
      name: "Base",
      parent: "HumanoidRootPart",
      offset: [0, 0, 0],
      parts: [{ shape: "Block", size: [2, 0.4, 2], position: [0, 0.2, 0], color: "#253653" }],
    },
    {
      name: "Lamp",
      parent: "Base",
      offset: [0, 0.4, 0],
      parts: [
        {
          shape: "Ball",
          size: [1, 1, 1],
          position: [0, 0.5, 0],
          color: "#39ECCD",
          material: "Neon",
        },
      ],
    },
  ],
  clips: [
    {
      name: "Pulse",
      duration: 2,
      loop: true,
      tracks: [
        {
          joint: "Lamp",
          keys: [
            { time: 0, rotation: [0, 0, 0] },
            { time: 1, position: [0, 0.6, 0], rotation: [0, 0, 0] },
            { time: 2, rotation: [0, 0, 0] },
          ],
        },
      ],
    },
  ],
};

export function validationTool(
  verified: (id: ThreadId, projectId: ProjectId) => Effect.Effect<{ folder: string }, ThreadError>,
): Tool {
  return {
    name: "rig_validate",
    description:
      "Validate a custom rig and its motions in this thread's rigs directory. Pass only the basename, such as beacon.rig.json, or omit file for the format and a working example.",
    parameters,
    run: ({ threadId, projectId }, args) =>
      Effect.gen(function* () {
        if (!projectId || !isThreadId(threadId)) return failed("Missing thread credential.");
        const { file } = yield* decodeArgs(args);
        if (file === undefined) return { structuredContent: { instructions, example } };
        if (!isFilename(file)) return failed(filenameHelp);
        const { folder } = yield* verified(threadId, projectId);
        const [entry] = yield* list(folder, file);
        if (!entry)
          return failed(`No regular rig file named ${file} in this thread's rigs directory.`);
        if ("error" in entry)
          return { isError: true, structuredContent: { file, message: entry.error } };
        const { name, joints, clips } = entry.model;
        return {
          structuredContent: {
            file,
            name,
            joints: joints.length,
            parts: joints.reduce((count, joint) => count + joint.parts.length, 0),
            motions: clips.map((clip) => clip.name),
          },
        };
      }).pipe(Effect.catchTag("ThreadError", ({ reason }) => Effect.succeed(failed(reason)))),
  };
}
