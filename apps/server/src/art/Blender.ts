import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { ArtFacts, ArtScene } from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Effect from "effect/Effect";
import { readRegularFile, safeDirectory } from "../assets/WorktreeAssetFiles.ts";
import { problem } from "../threads/Conversation.ts";
import { inLinuxEngine } from "../wsl/Channel.ts";
export type { Job, Output, Probe } from "./Transfer.ts";
import { remoteBuild, remoteProbe, type Job, type Output, type Probe } from "./Transfer.ts";
import { runIsolated } from "./Sandbox.ts";

const here = import.meta.dirname;
export const sdk = resolve(
  here,
  basename(here) === "dist" ? "../../.." : "../../../..",
  "packages/art-blender",
);
const queue = Semaphore.makeUnsafe(1);
export async function isolated<T>(
  files: Record<string, string | Buffer>,
  read: (dir: string) => Promise<T>,
  signal: AbortSignal,
) {
  if (signal.aborted) throw problem("Blender was cancelled.");
  await Effect.runPromise(queue.take(1), { signal }).catch(() => {
    throw problem("Blender was cancelled.");
  });
  try {
    const dir = await mkdtemp(join(tmpdir(), "rofoundry-art-"));
    try {
      const stop = AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]);
      await Promise.all(
        Object.entries(files).map(([file, data]) =>
          writeFile(join(dir, file), data, { flag: "wx", signal: stop }),
        ),
      );
      await runIsolated(dir, stop);
      stop.throwIfAborted();
      return await read(dir);
    } catch (error) {
      if (signal.aborted) throw problem("Blender was cancelled.");
      throw error;
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  } finally {
    Effect.runSync(queue.release(1));
  }
}
type Reader = (file: string, max: number) => Promise<Buffer>;
async function runJob<T>(
  job: Job & { probe?: true },
  signal: AbortSignal,
  collect: (read: Reader, output: string) => Promise<T>,
): Promise<T> {
  const { source, model, script, glb, fbx, ...options } = job;
  const runner = await readFile(join(sdk, "runner.py"), "utf8");
  return isolated(
    {
      "runner.py": runner,
      "job.json": JSON.stringify(options),
      ...(source ? { "source.blend": Buffer.from(source, "base64") } : {}),
      ...(model ? { "model.blend": Buffer.from(model, "base64") } : {}),
      ...(fbx ? { "import.fbx": Buffer.from(fbx, "base64") } : {}),
      ...(glb ? { "import.glb": Buffer.from(glb, "base64") } : {}),
      ...(script ? { "edit.py": script } : {}),
    },
    async (dir) => {
      const folder = await safeDirectory(dir);
      if (!folder) throw problem("Missing Blender job.");
      const read: Reader = async (file, max) => {
        const result = await readRegularFile(folder, file, max);
        if (!result || "error" in result || !result.bytes.length)
          throw problem("Missing or oversized Blender output: " + file);
        return Buffer.from(result.bytes);
      };
      const output = await readRegularFile(folder, "output.txt", 64 * 1024);
      const text = output && "bytes" in output ? Buffer.from(output.bytes).toString() : "";
      return collect(read, text.replaceAll("\r\n", "\n").trim());
    },
    signal,
  );
}
export const localProbe = (job: Job, signal: AbortSignal): Promise<Probe> =>
  runJob({ ...job, probe: true }, signal, async (read, output) => {
    const info = (await read("info.json", 1024 * 1024)).toString();
    const { scene } = Schema.decodeSync(Schema.fromJsonString(Schema.Struct({ scene: ArtScene })))(
      info,
    );
    return { scene, output };
  });
export const localBuild = (job: Job, signal: AbortSignal): Promise<Output> =>
  runJob(job, signal, async (read, output) => {
    const [info, blend, preview, product, sheet] = await Promise.all([
      read("info.json", 1024 * 1024),
      read("result.blend", 96 * 1024 * 1024),
      read("preview.glb", 64 * 1024 * 1024),
      read(job.kind === "animation" ? "export.rbxmx" : "export.fbx", 20_000_000),
      read("sheet.png", 8 * 1024 * 1024),
    ]);
    const facts = Schema.decodeSync(Schema.fromJsonString(ArtFacts))(info.toString());
    if (
      preview.toString("ascii", 0, 4) !== "glTF" ||
      preview.readUInt32LE(8) !== preview.length ||
      sheet.toString("ascii", 1, 4) !== "PNG"
    )
      throw problem("Invalid Blender preview.");
    if (job.kind === "model") {
      if (!product.toString("ascii", 0, 18).startsWith("Kaydara FBX Binary"))
        throw problem("Invalid FBX.");
    } else {
      const xml = product.toString();
      if (
        facts.duration <= 0 ||
        !xml.includes("KeyframeSequence") ||
        /<!|<Item\b(?![^>]*\bclass=["'](?:Pose|Keyframe|KeyframeMarker|KeyframeSequence)["'])/i.test(
          xml,
        )
      )
        throw problem("Invalid animation sequence.");
    }
    return {
      facts,
      output,
      source: blend.toString("base64"),
      preview: preview.toString("base64"),
      product: product.toString("base64"),
      sheet: sheet.toString("base64"),
    };
  });
export const build = (job: Job, signal: AbortSignal) =>
  inLinuxEngine ? remoteBuild(job, signal) : localBuild(job, signal);
/** Runs a script on a scene without saving anything. */
export const probe = (job: Job, signal: AbortSignal) =>
  inLinuxEngine ? remoteProbe(job, signal) : localProbe(job, signal);
