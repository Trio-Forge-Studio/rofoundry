import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ThreadError } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { adopt } from "../resources/Workload.ts";
import { problem } from "../threads/Conversation.ts";
import { blenderInspection, blenderProp, blenderVersion, inspectionViews } from "./BlenderProp.ts";
import { decodePng, encodePng, tile } from "./ImagePng.ts";
import {
  type BlenderJob,
  generationLimit,
  ModelFacts,
  type ModelFile,
  type ModelInspection,
} from "./Script.ts";
import type { Output } from "./Generate.ts";

const modelLimit = 32 * 1024 * 1024;
const previewPrefix = "data:image/png;base64,";
const previewLimit = Math.floor((160 * 1024 - previewPrefix.length) / 4) * 3;

const presets = [
  { pattern: /\b(?:crystals?|gems?|geodes?|ore)\b/i, id: "crystal", name: "Crystal cluster" },
  { pattern: /\b(?:mushrooms?|toadstools?|fungi)\b/i, id: "mushroom", name: "Mushroom cluster" },
  { pattern: /\b(?:pines?|trees?|firs?|spruces?)\b/i, id: "pine", name: "Pine tree" },
  { pattern: /\b(?:barrels?|casks?|kegs?)\b/i, id: "barrel", name: "Stave barrel" },
  { pattern: /\b(?:rocks?|boulders?|stones?)\b/i, id: "rock", name: "Boulder cluster" },
] as const;
const crate = { id: "crate", name: "Supply crate" } as const;
const colors = [
  { pattern: /\b(?:teal|turquoise|cyan|aqua)\b/i, id: "teal" },
  { pattern: /\b(?:amber|gold|orange|yellow)\b/i, id: "amber" },
  { pattern: /\b(?:red|crimson|scarlet)\b/i, id: "red" },
  { pattern: /\b(?:green|emerald|lime)\b/i, id: "green" },
  { pattern: /\b(?:blue|navy|indigo)\b/i, id: "blue" },
  { pattern: /\b(?:purple|violet|lavender|pink)\b/i, id: "purple" },
  { pattern: /\b(?:gr[ae]y|silver)\b/i, id: "gray" },
] as const;

function validFbx(bytes: Buffer) {
  return (
    (bytes.length > 27 &&
      bytes.toString("latin1", 0, 23) === "Kaydara FBX Binary  \u0000\u001a\u0000") ||
    (bytes.toString("ascii", 0, 6) === "; FBX " &&
      bytes.subarray(0, 1024).includes("FBXHeaderExtension:"))
  );
}

function previewData(bytes: Buffer) {
  if (
    bytes.length < 45 ||
    bytes.length > previewLimit ||
    bytes.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" ||
    bytes.toString("hex", bytes.length - 12) !== "0000000049454e44ae426082"
  ) {
    return "";
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width === 0 || height === 0 || width > 512 || height > 512) return "";
  return previewPrefix + bytes.toString("base64");
}

const decodeFacts = Schema.decodeUnknownSync(Schema.fromJsonString(ModelFacts));

/** Blender runs one job at a time. The others wait, because a finished script is costly to lose. */
const queue = Semaphore.makeUnsafe(1);

function startBlender(directory: string, args: readonly string[], signal: AbortSignal) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|SystemRoot|WINDIR|SystemDrive|TEMP|TMP|TMPDIR|LANG)$/i.test(key),
    ),
  );
  env.BLENDER_USER_RESOURCES = join(directory, "profile");
  return new Promise<number | null>((resolve, reject) => {
    const child = spawn(
      "blender",
      [
        "--background",
        "--factory-startup",
        "--disable-autoexec",
        "--offline-mode",
        "--threads",
        "2",
        "--python-exit-code",
        "1",
        "--python",
        join(directory, "prop.py"),
        "--",
        ...args,
      ],
      { cwd: directory, env, signal, killSignal: "SIGKILL", windowsHide: true, stdio: "ignore" },
    );
    adopt(child, directory);
    let launchError: NodeJS.ErrnoException | undefined;
    child.once("error", (error: NodeJS.ErrnoException) => {
      launchError = error;
    });
    child.once("close", (code) => {
      if (launchError?.code === "ENOENT") {
        reject(problem(`Install Blender ${blenderVersion} and add blender to PATH.`));
      } else {
        resolve(code);
      }
    });
  });
}

async function localFile(path: string, maxBytes: number) {
  if ((await stat(path)).size > maxBytes) throw problem("Blender output exceeds the size limit.");
  return readFile(path);
}

/** Runs `prop.py` in a temporary folder with these files, then reads what it wrote. */
async function blender<T>(
  files: Readonly<Record<string, string | Buffer>>,
  args: readonly string[],
  read: (directory: string) => Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  const cancelled = () => problem("Blender was cancelled.");
  if (signal?.aborted) throw cancelled();
  await Effect.runPromise(queue.take(1), { signal }).catch(() => {
    throw cancelled();
  });
  const deadline = AbortSignal.timeout(generationLimit.ms);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let directory: string | undefined;
  try {
    const folder = (directory = await mkdtemp(join(tmpdir(), "rofoundry-blender-")));
    await Promise.all(
      Object.entries(files).map(([name, data]) =>
        writeFile(join(folder, name), data, { flag: "wx", signal: stop }),
      ),
    );
    const code = await startBlender(folder, args, stop);
    stop.throwIfAborted();
    if (code === 78) throw problem(`Blender ${blenderVersion} is required.`);
    if (code === 79)
      throw problem((await localFile(join(folder, "error.txt"), 8192)).toString("utf8"));
    if (code !== 0) throw problem("Blender could not render the model.");
    const result = await read(folder);
    stop.throwIfAborted();
    return result;
  } catch (error) {
    if (signal?.aborted) throw cancelled();
    if (deadline.aborted) throw problem(`Blender timed out after ${generationLimit.label}.`);
    if (error instanceof ThreadError) throw error;
    throw problem("Blender could not generate the model files.");
  } finally {
    try {
      if (directory) {
        await rm(directory, { recursive: true, force: true, maxRetries: 3 }).catch(() => {
          throw problem("Blender could not clean up its temporary files.");
        });
      }
    } finally {
      Effect.runSync(queue.release(1));
    }
  }
}

export function blenderModel(job: BlenderJob, signal?: AbortSignal): Promise<Output> {
  const preset =
    job.type === "preset"
      ? (presets.find((option) => option.pattern.test(job.prompt)) ?? crate)
      : undefined;
  const color =
    job.type === "preset"
      ? (colors.find((option) => option.pattern.test(job.prompt))?.id ?? "")
      : "";
  return blender(
    {
      "prop.py": blenderProp(job.type === "script"),
      ...(job.type === "script" && { "mesh.py": job.script }),
    },
    [preset?.id ?? "", color, String(job.seed)],
    async (directory) => {
      const [bytes, png, version] = await Promise.all([
        localFile(join(directory, "model.fbx"), modelLimit),
        localFile(join(directory, "preview.png"), previewLimit),
        localFile(join(directory, "version.txt"), 32),
      ]);
      const preview = previewData(png);
      if (!validFbx(bytes) || !preview)
        throw problem("Blender produced an invalid model or preview.");
      return {
        bytes,
        mime: "model/fbx",
        preview,
        model: `Blender ${version.toString("utf8")}` + (preset ? ` · ${preset.name} preset` : ""),
        name: preset?.name ?? "3D model",
      };
    },
    signal,
  );
}

export function inspectModel(
  { mime, data }: ModelFile,
  signal?: AbortSignal,
): Promise<ModelInspection> {
  return blender(
    {
      "prop.py": blenderInspection,
      [mime === "model/fbx" ? "model.fbx" : "model.glb"]: Buffer.from(data, "base64"),
    },
    ["", "", "0"],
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
    signal,
  );
}
