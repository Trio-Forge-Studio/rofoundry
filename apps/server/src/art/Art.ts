import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ArtKind,
  ArtPreset,
  ArtSlug,
  ArtDigest,
  ThreadId,
  ThreadError,
  type ProjectId,
} from "@rofoundry/contracts";
import type { ArtUploadInput } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { problem } from "../threads/Conversation.ts";
import type { Tool, ToolResult } from "../mcp/Gateway.ts";
import { animationMime, type uploadRobloxAsset } from "../assets/RobloxAssets.ts";
import { uploadReceipt } from "../assets/UploadReceipt.ts";
import { build, sdk, type Job } from "./Blender.ts";
import * as Store from "./Store.ts";

const writers = new Map<string, { lock: Semaphore.Semaphore; active: number }>();
function writeAsset<A, E>(folder: string, file: string, task: Effect.Effect<A, E>) {
  const key = join(folder, file);
  return Effect.acquireUseRelease(
    Effect.sync(() => {
      const writer = writers.get(key) ?? { lock: Semaphore.makeUnsafe(1), active: 0 };
      writer.active++;
      writers.set(key, writer);
      return writer;
    }),
    (writer) => writer.lock.withPermits(1)(task),
    (writer) =>
      Effect.sync(() => {
        if (--writer.active === 0) writers.delete(key);
      }),
  );
}
const io = <T>(fn: (signal: AbortSignal) => Promise<T>) =>
  Effect.tryPromise({
    try: fn,
    catch: (e) =>
      e instanceof ThreadError
        ? e
        : problem(e instanceof Error ? e.message.slice(-2000) : "Could not process art asset."),
  });
const art = (folder: string) => Store.directory(folder, "art");
export const list = (folder: string) => io(() => Store.catalog(folder));
export const find = (folder: string, file: string) =>
  io(async () => Store.revision(await art(folder), file));

async function job(
  folder: string,
  draft: Store.Draft | Store.Revision,
  override?: Store.Revision,
): Promise<Job> {
  const dir = await art(folder);
  const model = override?.source ?? draft.model;
  const { kind, preset, name, loop } = draft;
  return {
    kind,
    preset,
    name,
    loop,
    seed: 1,
    ...("source" in draft
      ? { source: (await Store.blob(dir, draft.source, ".blend")).toString("base64") }
      : {}),
    ...(model ? { model: (await Store.blob(dir, model, ".blend")).toString("base64") } : {}),
  };
}

const previews = new Map<string, Buffer>();
function cache(key: string, data: Buffer) {
  previews.set(key, data);
  let total = 0;
  for (const [id, bytes] of [...previews.entries()].toReversed()) {
    total += bytes.length;
    if (total > 96 * 1024 * 1024) previews.delete(id);
  }
}
export const preview = (
  folder: string,
  input: { file: string; sha256: string; model?: string; modelSha256?: string },
) =>
  io(async (signal) => {
    const { file, sha256, model, modelSha256 } = input;
    if (file === "R6" || file === "R15") {
      const hit = previews.get(file);
      if (hit) return hit.toString("base64");
      const result = await build(
        { kind: "model", name: file, preset: file, loop: false, seed: 1 },
        signal,
      );
      cache(file, Buffer.from(result.preview, "base64"));
      return result.preview;
    }
    const dir = await art(folder);
    const rev = await Store.revision(dir, file, sha256);
    if (!model) return (await Store.blob(dir, rev.preview, ".glb")).toString("base64");
    if (!modelSha256) throw problem("Choose a model revision.");
    const target = await Store.revision(dir, model, modelSha256);
    if (rev.kind !== "animation" || target.kind !== "model" || target.rig !== rev.rig)
      throw problem("Select a model with matching skeleton: " + rev.rig);
    const key = sha256 + ":" + modelSha256;
    const hit = previews.get(key);
    if (hit) return hit.toString("base64");
    const output = await build(await job(folder, rev, target), signal);
    if (output.facts.rig !== rev.rig) throw problem("The target skeleton changed.");
    cache(key, Buffer.from(output.preview, "base64"));
    return output.preview;
  });

export const accept = (
  home: string,
  folder: string,
  input: ArtUploadInput,
  upload: typeof uploadRobloxAsset,
) =>
  writeAsset(
    folder,
    input.file,
    io(async (signal) => {
      const { projectId, file, sha256, creatorType, creatorId, apiKey, again } = input;
      const dir = await art(folder);
      const rev = await Store.revision(dir, file, sha256);
      const { kind } = rev;
      const checkCompanion = async () => {
        if (!input.companion) return;
        const other = await Store.revision(dir, input.companion.file, input.companion.sha256);
        if (other.kind === kind || other.rig !== rev.rig || rev.rig === "Static")
          throw problem("Incompatible preview.");
        await Store.blob(dir, other.source, ".blend");
      };
      await checkCompanion();
      await Store.blob(dir, rev.source, ".blend");
      if (rev.model) await Store.blob(dir, rev.model, ".blend");
      const review = await Store.blob(dir, rev.preview, ".glb");
      if (!review.length) throw problem("Missing preview.");
      await submitted(dir, file, sha256);
      const bytes = await Store.blob(dir, rev.product, Store.extension(kind));
      const id = await upload(
        {
          name: Array.from(rev.name.trim().replaceAll(/\s+/g, " ")).slice(0, 50).join("").trim(),
          mime: kind === "model" ? "model/fbx" : animationMime,
          bytes,
          creatorType,
          creatorId,
          apiKey,
          again,
        },
        uploadReceipt(home, projectId, rev.product, { type: creatorType, id: creatorId }),
        signal,
      );
      await Store.revision(dir, file, sha256);
      await checkCompanion();
      await submitted(dir, file, sha256);
      const destination = await Store.directory(folder, kind + "s");
      await Store.atomic(
        destination,
        file + ".roblox.json",
        JSON.stringify({ [kind + "Id"]: id, sha256 }, null, 2) + "\n",
      );
      return {
        id,
        kind,
        ...(input.contribute && !rev.imported && review.length <= 32 * 1024 * 1024
          ? { contribution: { bytes: review, sha256: rev.preview } }
          : {}),
      };
    }),
  );

async function submitted(dir: Awaited<ReturnType<typeof art>>, file: string, sha256: string) {
  const marker = await Store.read(dir, file + ".submitted", 128);
  if (marker?.toString() !== sha256) throw problem("Submit the latest revision first.");
}

async function commit(folder: string, rev: Store.Revision) {
  const dir = await art(folder);
  if (rev.kind === "animation") {
    const animation = await Store.blob(dir, rev.product, ".rbxmx");
    await Store.atomic(await Store.directory(folder, "animations"), rev.file + ".rbxmx", animation);
  }
  await Store.atomic(dir, rev.file + ".json", JSON.stringify(rev, null, 2) + "\n");
}
async function submit(folder: string, rev: Store.Revision) {
  const dir = await art(folder);
  const hash = Store.version(rev);

  await Store.atomic(dir, rev.file + ".submitted", hash);
}

const fileParam = { file: ArtSlug };
const args = Schema.Struct({
  file: Schema.optionalKey(ArtSlug),
  kind: Schema.optionalKey(ArtKind),
  preset: Schema.optionalKey(ArtPreset),
  name: Schema.optionalKey(Schema.NonEmptyString.check(Schema.isMaxLength(80))),
  model: Schema.optionalKey(ArtSlug),
  script: Schema.optionalKey(Schema.NonEmptyString.check(Schema.isMaxLength(128 * 1024))),
  rebuild: Schema.optionalKey(Schema.Boolean),
  edited: Schema.optionalKey(Schema.Boolean),
  loop: Schema.optionalKey(Schema.Boolean),
  sha256: Schema.optionalKey(ArtDigest),
});
const fields = args.fields;
const operations = [
  [
    "art_list",
    "List Blender models and animations in this thread, including revision digests.",
    {},
  ],
  [
    "art_create",
    "Create a Blender draft with a lowercase hyphenated slug. Choose R6 or R15 for players, Static for props, Custom for a new skeleton. Pass model for a compatible character.",
    { ...fileParam, kind: ArtKind, preset: ArtPreset, name: fields.name, model: fields.model },
  ],
  [
    "art_execute",
    "Apply Python to the current .blend in isolation, save a new revision and inspect it. Use art_inspect without file for the SDK. Pass sha256 to protect a specific revision.",
    { ...fileParam, script: Schema.NonEmptyString, loop: fields.loop, sha256: fields.sha256 },
  ],
  [
    "art_inspect",
    "Get the Blender SDK and examples, or inspect a revision and view its render.",
    { file: args.fields.file },
  ],
  [
    "art_build",
    "Validate and sync to Studio. Use rebuild to re-export the saved source, or edited to import a manually edited copy at art/<file>.blend. Both create a new revision.",
    { ...fileParam, sha256: fields.sha256, rebuild: fields.rebuild, edited: fields.edited },
  ],
  [
    "art_submit",
    "Submit exactly this built revision for review in Assets. Integration and playtests are required. The creator accepts or comments.",
    { ...fileParam, sha256: ArtDigest },
  ],
] as const;
async function execute(
  folder: string,
  operation: string,
  input: typeof args.Type,
  signal: AbortSignal,
): Promise<ToolResult> {
  if (operation === "art_list")
    return {
      structuredContent: {
        assets: await Promise.all(
          (await Store.manifests(folder)).map(async (item) => {
            if (!("source" in item))
              return {
                file: item.file,
                kind: item.kind,
                preset: item.preset,
                name: item.name,
                draft: true,
              };
            const { joints, ...summary } = await Store.entry(folder, item);
            return Object.assign(summary, { joints: Array.from(joints) });
          }),
        ),
      },
    };
  if (operation === "art_inspect" && !input.file) {
    const instructions = await readFile(join(sdk, "README.md"), "utf8");
    const examples = await Promise.all(
      ["Static", "R6", "R15", "Custom"].map(async (key) => [
        key,
        await readFile(join(sdk, "examples", key + ".py"), "utf8"),
      ]),
    );
    return { structuredContent: { instructions, examples: Object.fromEntries(examples) } };
  }
  if (!input.file) throw problem("Choose an asset file.");
  const file = Store.slug(input.file);
  const dir = await art(folder);
  const current = await Store.load(dir, file);
  if (operation === "art_create") {
    if (current) throw problem("This slug exists. Use art_execute on the existing source.");
    const target = input.model ? await Store.revision(dir, input.model) : undefined;
    if (
      target &&
      (target.kind !== "model" ||
        target.rig === "Static" ||
        target.preset !== input.preset ||
        input.kind !== "animation")
    )
      throw problem("Choose a rigged model matching the animation preset.");
    if (
      input.kind === "animation" &&
      (input.preset === "Static" || (input.preset === "Custom" && !target))
    )
      throw problem("An animation needs R6, R15, or a rigged model.");
    const draft = Schema.decodeUnknownSync(Store.Draft)({
      file,
      kind: input.kind,
      preset: input.preset,
      name: input.name ?? file,
      loop: false,
      rig: target?.rig ?? input.preset,
      ...(target ? { model: target.source } : {}),
      ...(target?.imported ? { imported: true } : {}),
    });
    await Store.atomic(dir, file + ".json", JSON.stringify(draft, null, 2) + "\n");
    return {
      structuredContent: {
        ...draft,
        next: "Use art_execute with your script. Inspect the render and submit the revision.",
      },
    };
  }
  if (!current) throw problem("Create this asset first.");
  if (input.sha256 && (!("source" in current) || input.sha256 !== Store.version(current)))
    throw problem("Revision changed.");
  let rev: Store.Revision;
  if (
    operation === "art_execute" ||
    (operation === "art_build" && (input.rebuild || input.edited || !("source" in current)))
  ) {
    if (operation === "art_execute" && !input.script) throw problem("A Python script is required.");
    const request = await job(folder, current);
    if (input.edited) {
      const source = await Store.read(dir, file + ".blend", 96 * 1024 * 1024);
      if (!source?.length) throw problem("Save the edited copy at art/" + file + ".blend first.");
      Object.assign(request, { source: source.toString("base64") });
    }
    const loop = input.loop ?? current.loop;
    const result = await build(
      { ...request, loop, ...(input.script ? { script: input.script } : {}) },
      signal,
    );
    const fresh = await Store.load(dir, file);
    if (JSON.stringify(fresh) !== JSON.stringify(current))
      throw problem("Source changed during build.");
    rev = await Store.save(
      dir,
      { ...current, loop, ...(input.edited ? { imported: true } : {}) },
      result,
    );
    await commit(folder, rev);
  } else {
    rev = await Store.revision(dir, file, input.sha256);
    if (operation === "art_build" || operation === "art_submit") {
      await Store.blob(dir, rev.sheet, ".png");
      if (rev.model) await Store.blob(dir, rev.model, ".blend");
      await Store.blob(dir, rev.source, ".blend");
      await Store.blob(dir, rev.preview, ".glb");
      await Store.blob(dir, rev.product, Store.extension(rev.kind));
      if (operation === "art_build") await commit(folder, rev);
      else await submit(folder, rev);
    }
  }
  const item = await Store.entry(folder, rev);
  const sheet = await Store.blob(dir, rev.sheet, ".png");
  return {
    structuredContent: {
      ...item,
      joints: [...item.joints],
      source: "art/" + rev.source + ".blend",
    },
    images: [{ mimeType: "image/png", data: sheet.toString("base64") }],
  };
}

export function tools(
  verify: (id: ThreadId, project: ProjectId) => Effect.Effect<{ folder: string }, ThreadError>,
): Tool[] {
  return operations.map(([name, description, parameters]) => ({
    name,
    description,
    parameters,
    run: ({ threadId, projectId }, raw) =>
      Effect.gen(function* () {
        if (!projectId || !Schema.is(ThreadId)(threadId))
          return yield* problem("Missing thread credential.");
        const { folder } = yield* verify(threadId, projectId);
        const checked = yield* Schema.decodeEffect(Schema.Struct(parameters))(raw, {
          onExcessProperty: "error",
        });
        const input = yield* Schema.decodeEffect(args)(checked);
        const task = io((signal) => execute(folder, name, input, signal));
        return yield* name === "art_inspect" || name === "art_list"
          ? task
          : writeAsset(folder, input.file ?? "", task);
      }).pipe(
        Effect.catch((e) =>
          Effect.succeed<ToolResult>({ isError: true, structuredContent: { message: e.message } }),
        ),
      ),
  }));
}
export const importModel = (
  folder: string,
  file: string,
  preset: typeof ArtPreset.Type,
  source: { mime: string; data: string },
) =>
  writeAsset(
    folder,
    file,
    io(async (signal) => {
      const dir = await art(folder);
      if (await Store.load(dir, file)) throw problem("Choose a new model slug.");
      if (source.mime !== "model/gltf-binary" && source.mime !== "model/fbx")
        throw problem("Select a GLB or FBX model.");
      const draft = {
        file,
        kind: "model",
        name: file,
        preset,
        loop: false,
        imported: true,
        rig: preset,
      } satisfies Store.Draft;
      const script = await readFile(join(sdk, "import_model.py"), "utf8");
      const result = await build(
        {
          kind: draft.kind,
          preset,
          name: file,
          loop: false,
          seed: 1,
          script,
          ...(source.mime === "model/fbx" ? { fbx: source.data } : { glb: source.data }),
        },
        signal,
      );
      if (await Store.load(dir, file)) throw problem("Model created during import.");
      const rev = await Store.save(dir, draft, result);
      await commit(folder, rev);
      return execute(folder, "art_inspect", { file }, signal);
    }),
  );

export const importAnimation = (folder: string, file: string, bytes: Buffer) =>
  writeAsset(
    folder,
    file,
    io(async (signal) => {
      const dir = await art(folder);
      Store.slug(file);
      if (await Store.load(dir, file))
        throw problem("Choose a different name. This animation already exists.");
      const json = bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12));
      const { nodes, asset } = Schema.decodeSync(
        Schema.fromJsonString(
          Schema.Struct({
            asset: Schema.Struct({
              extras: Schema.optionalKey(
                Schema.Struct({
                  rofoundry: Schema.optionalKey(
                    Schema.Struct({
                      version: Schema.Literal(1),
                      preset: ArtPreset,
                      loop: Schema.Boolean,
                    }),
                  ),
                }),
              ),
            }),
            nodes: Schema.Array(Schema.Struct({ name: Schema.optionalKey(Schema.String) })),
          }),
        ),
      )(json);
      const names = new Set(nodes.map((n) => n.name));
      const metadata = asset.extras?.rofoundry;
      const preset =
        metadata?.preset ??
        (names.has("LowerTorso") ? "R15" : names.has("Left Arm") ? "R6" : "Custom");
      const loop = metadata?.loop ?? false;
      const draft = {
        file,
        kind: "animation" as const,
        preset,
        name: file,
        loop,
        imported: true,
        rig: preset,
      } satisfies Store.Draft;
      const script = await readFile(join(sdk, "import_animation.py"), "utf8");
      const output = await build(
        {
          kind: draft.kind,
          preset,
          name: file,
          loop,
          seed: 1,
          script,
          glb: bytes.toString("base64"),
        },
        signal,
      );
      if (await Store.load(dir, file)) throw problem("Animation created during import.");
      const rev = await Store.save(dir, draft, output);
      await commit(folder, rev);
      await submit(folder, rev);
      return file;
    }),
  );
