import { readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import {
  ArtKind,
  ArtPreset,
  ArtPriority,
  ArtSlug,
  ArtDigest,
  ThreadId,
  ThreadError,
  type ProjectId,
} from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { problem } from "../threads/Conversation.ts";
import type { Tool, ToolResult } from "../mcp/Gateway.ts";
import { readRegularFile, safeDirectory } from "../assets/WorktreeAssetFiles.ts";
import { build, probe, sdk, type Job, type Output } from "./Blender.ts";
import { scriptLimit } from "./Transfer.ts";
import { gameSetup } from "./Setup.ts";
import * as Store from "./Store.ts";

const writers = new Map<string, { lock: Semaphore.Semaphore; active: number }>();
function locked<A, E>(key: string, task: Effect.Effect<A, E>) {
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
const writeAsset = <A, E>(folder: string, file: string, task: Effect.Effect<A, E>) =>
  locked(join(folder, file), task);
const io = <T>(fn: (signal: AbortSignal) => Promise<T>) =>
  Effect.tryPromise({
    try: fn,
    catch: (e) =>
      e instanceof ThreadError
        ? e
        : problem(e instanceof Error ? e.message.slice(-2000) : "Could not process art asset."),
  });
/** Assets can share files in `art/`, so one change at a time saves, points to them and removes them. */
const exclusive = <T>(folder: string, fn: () => Promise<T>) =>
  Effect.runPromise(locked(join(folder, "art") + "/*", io(fn)));
const art = (folder: string) => Store.directory(folder, "art");
export const list = (folder: string) => io(() => Store.catalog(folder));
export const find = (folder: string, file: string) =>
  io(async () => Store.revision(await art(folder), file));

async function job(folder: string, draft: Store.Draft | Store.Revision): Promise<Job> {
  const dir = await art(folder);
  const { kind, preset, name, loop, priority } = draft;
  const read = async (id: string) => (await Store.blob(dir, id, ".blend")).toString("base64");
  const source = "source" in draft ? await read(draft.source) : undefined;
  // A saved clip keeps its own scene. A merge can lose the model that it was made on.
  const model =
    draft.model &&
    (await read(draft.model).catch((error: unknown) => {
      if (!source) throw error;
      return undefined;
    }));
  return {
    kind,
    preset,
    name,
    loop,
    ...(priority ? { priority } : {}),
    seed: 1,
    ...(source ? { source } : {}),
    ...(model ? { model } : {}),
  };
}

export const preview = (folder: string, { file, sha256 }: { file: string; sha256: string }) =>
  io(async () => {
    if (file === "R6" || file === "R15")
      return readFile(join(sdk, "presets", file + ".glb"), "base64");
    const dir = await art(folder);
    const rev = await Store.revision(dir, file, sha256);
    return (await Store.blob(dir, rev.preview, ".glb")).toString("base64");
  });

/** The GLB that the community receives, unless someone else made the asset. */
export const contribution = (folder: string, rev: Store.Revision) =>
  io(async () => {
    if (rev.imported) return undefined;
    const data = await Store.blob(await art(folder), rev.preview, ".glb");
    return data.length <= 32 * 1024 * 1024 ? data : undefined;
  });

/** Saves a build as the current revision and gives it to Studio. */
const commit = (folder: string, draft: Store.Draft, output: Output, model?: string) =>
  exclusive(folder, async () => {
    const dir = await art(folder);
    // Another change can have removed the model that this build started from.
    if (model) await Store.put(dir, model, ".blend");
    const rev = await Store.save(dir, draft, output);
    await Store.atomic(dir, rev.file + ".json", JSON.stringify(rev, null, 2) + "\n");
    await Store.prune(folder);
    return { rev, warnings: await Store.sync(folder) };
  });

const text = (max: number) => Schema.NonEmptyString.check(Schema.isMaxLength(max));
const args = Schema.Struct({
  file: Schema.optionalKey(ArtSlug),
  kind: Schema.optionalKey(ArtKind),
  preset: Schema.optionalKey(ArtPreset),
  name: Schema.optionalKey(text(80)),
  model: Schema.optionalKey(ArtSlug),
  script: Schema.optionalKey(text(scriptLimit)),
  path: Schema.optionalKey(text(512)),
  fresh: Schema.optionalKey(Schema.Boolean),
  rebuild: Schema.optionalKey(Schema.Boolean),
  edited: Schema.optionalKey(Schema.Boolean),
  loop: Schema.optionalKey(Schema.Boolean),
  priority: Schema.optionalKey(ArtPriority),
  sha256: Schema.optionalKey(ArtDigest),
});
const fields = args.fields;
const fileParam = { file: ArtSlug };
const scriptParams = { script: fields.script, path: fields.path };
const operations = [
  [
    "art_list",
    "List the Blender models and animations of this thread with their digests. A row with an error names a manifest to repair or delete. modelChanged marks a clip made on an older revision of its model.",
    {},
  ],
  [
    "art_create",
    "Create a Blender draft with a lowercase hyphenated slug. Choose R6 or R15 for players, Static for props, Custom for a new skeleton. Pass model to animate a character of this project.",
    { ...fileParam, kind: ArtKind, preset: ArtPreset, name: fields.name, model: fields.model },
  ],
  [
    "art_execute",
    "Run Python on the current .blend in isolation, save a new revision and return its render, scene and printed output. Studio loads it at the next build. Pass the code in script, or a file of this worktree in path. fresh starts again from the preset instead of the saved scene. model moves a clip to the current revision of that model. priority sets how a clip mixes with others: Idle or Movement for the loops of a character, Action (the default) for the rest. Pass sha256 to protect a specific revision. Use art_inspect without file for the SDK.",
    {
      ...fileParam,
      ...scriptParams,
      fresh: fields.fresh,
      model: fields.model,
      loop: fields.loop,
      priority: fields.priority,
      sha256: fields.sha256,
    },
  ],
  [
    "art_inspect",
    "Without file, get the Blender SDK and examples. With file, view the render of the current revision and its scene: objects, sizes, materials and warnings. Add script or path to run Python that only reads the scene and return what it prints. Nothing is saved.",
    { file: fields.file, ...scriptParams },
  ],
  [
    "art_build",
    "Check the files of a revision and give it to Studio. Use rebuild to export the saved source again, model to move a clip to the current revision of that model, or edited to import a manually edited copy at art/<file>.blend. These three create a new revision.",
    {
      ...fileParam,
      sha256: fields.sha256,
      rebuild: fields.rebuild,
      edited: fields.edited,
      model: fields.model,
    },
  ],
  [
    "art_delete",
    "Delete a draft, model or animation with its files and its recorded Roblox ID. Every model and animation in the published commit is uploaded, so delete the ones that the game does not use.",
    { ...fileParam, sha256: fields.sha256 },
  ],
] as const;

const sheetViews = {
  model:
    "Top row: front three-quarter, right side, back three-quarter. Bottom row: left side, top, underneath. Pink faces point away from the viewer. Roblox does not draw them.",
  animation:
    "Eight moments, at sheetTimes in seconds. Rows 1 and 2 show the first four from the front and from the right side. Rows 3 and 4 show the last four. Pink faces point away from the viewer.",
};

async function summary(folder: string, item: Store.Draft | Store.Revision, sources: Sources) {
  const { file, kind, preset, name, priority, modelFile } = item;
  if (!("source" in item)) return { file, kind, preset, name, draft: true };
  const { joints, ...entry } = await Store.entry(folder, item);
  const latest = modelFile && sources.get(modelFile);
  return {
    ...entry,
    preset,
    ...(priority ? { priority } : {}),
    ...(item.markers?.length ? { markers: item.markers.map((marker) => ({ ...marker })) } : {}),
    ...(latest && latest !== item.model ? { modelChanged: true } : {}),
    joints: Array.from(joints),
  };
}
type Sources = ReadonlyMap<string, string>;
const sourcesOf = (rows: Awaited<ReturnType<typeof Store.manifests>>): Sources =>
  new Map(
    rows.flatMap((row) =>
      "item" in row && "source" in row.item ? [[row.file, row.item.source] as const] : [],
    ),
  );

async function describe(
  folder: string,
  rev: Store.Revision,
  extra: { output?: string; warnings?: string[] } = {},
): Promise<ToolResult> {
  const { scene, sheetTimes, keyframes } = rev;
  const sheet = await Store.blob(await art(folder), rev.sheet, ".png");
  const facts = {
    ...(await summary(folder, rev, sourcesOf(await Store.manifests(folder)))),
    ...(keyframes ? { keyframes } : {}),
    ...(scene ? { scene } : {}),
    sheet: sheetViews[rev.kind],
    ...(sheetTimes ? { sheetTimes } : {}),
    source: "art/" + rev.source + ".blend",
    ...(extra.output ? { output: extra.output } : {}),
    ...(extra.warnings?.length ? { warnings: extra.warnings } : {}),
  };
  return {
    structuredContent: toJson(facts),
    images: [{ mimeType: "image/png", data: sheet.toString("base64") }],
  };
}
const toJson = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Json));

async function scriptOf(folder: string, { script, path }: typeof args.Type) {
  if (script && path) throw problem("Pass script or path, not both.");
  if (!path) return script;
  const file = normalize(path);
  if (isAbsolute(file) || file.startsWith("..") || !file.endsWith(".py"))
    throw problem("Pass the path of a .py file in this worktree.");
  const dir = await safeDirectory(join(folder, dirname(file)));
  const data = dir && (await readRegularFile(dir, basename(file), scriptLimit));
  if (!data) throw problem(`No script at ${path}.`);
  if ("error" in data) throw problem(data.error);
  return Buffer.from(data.bytes).toString("utf8");
}

async function rigged(dir: Awaited<ReturnType<typeof art>>, file: string, preset?: string) {
  const target = await Store.revision(dir, file);
  if (target.kind !== "model" || target.rig === "Static" || target.preset !== preset)
    throw problem("Choose a rigged model matching the animation preset.");
  return target;
}

async function sdkGuide(folder: string, template: string): Promise<ToolResult> {
  const instructions = await readFile(join(sdk, "README.md"), "utf8");
  const examples = await Promise.all(
    ["Static", "R6", "R15", "Custom"].map(async (key) => [
      key,
      await readFile(join(sdk, "examples", key + ".py"), "utf8"),
    ]),
  );
  const setup = await gameSetup(folder, template);
  return {
    structuredContent: {
      instructions,
      examples: Object.fromEntries(examples),
      ...(setup ? { setup } : {}),
    },
  };
}

async function create(
  folder: string,
  template: string,
  file: string,
  input: typeof args.Type,
): Promise<ToolResult> {
  const dir = await art(folder);
  if (await Store.load(dir, file))
    throw problem("This slug exists. Use art_execute on the existing source.");
  if (input.model && input.kind !== "animation")
    throw problem("Choose a rigged model matching the animation preset.");
  if (
    input.kind === "animation" &&
    (input.preset === "Static" || (input.preset === "Custom" && !input.model))
  )
    throw problem("An animation needs R6, R15, or a rigged model.");
  const draft = await exclusive(folder, async () => {
    const target = input.model ? await rigged(dir, input.model, input.preset) : undefined;
    const item = Schema.decodeUnknownSync(Store.Draft)({
      file,
      kind: input.kind,
      preset: input.preset,
      name: input.name ?? file,
      loop: false,
      rig: target?.rig ?? input.preset,
      ...(target ? { model: target.source, modelFile: target.file } : {}),
      ...(target?.imported ? { imported: true } : {}),
    });
    await Store.atomic(dir, file + ".json", JSON.stringify(item, null, 2) + "\n");
    return item;
  });
  const setup = await gameSetup(folder, template);
  return {
    structuredContent: {
      ...draft,
      next: "Use art_execute with your script, then inspect the render.",
      ...(setup ? { setup: "Call art_inspect without file. This game needs changes first." } : {}),
    },
  };
}

async function execute(
  { folder, template }: { folder: string; template: string },
  operation: string,
  input: typeof args.Type,
  signal: AbortSignal,
): Promise<ToolResult> {
  if (operation === "art_list") {
    const rows = await Store.manifests(folder);
    const sources = sourcesOf(rows);
    const assets = await Promise.all(
      rows.map(async (row) => {
        if ("error" in row) return row;
        return summary(folder, row.item, sources).catch((error: unknown) => ({
          file: row.file,
          error: error instanceof Error ? error.message : "Cannot read this asset.",
        }));
      }),
    );
    return { structuredContent: toJson({ assets }) };
  }
  if (operation === "art_inspect" && !input.file) return sdkGuide(folder, template);
  if (!input.file) throw problem("Choose an asset file.");
  const file = Store.slug(input.file);
  if (operation === "art_create") return create(folder, template, file, input);
  const dir = await art(folder);
  if (operation === "art_delete" && !input.sha256) {
    const rows = await Store.manifests(folder);
    if (!rows.some((row) => row.file === file)) throw problem("No asset has this slug.");
    await exclusive(folder, () => Store.remove(folder, file));
    return { structuredContent: { deleted: file } };
  }
  const current = await Store.load(dir, file);
  if (!current) throw problem("Create this asset first.");
  if (input.sha256 && (!("source" in current) || input.sha256 !== Store.version(current)))
    throw problem("Revision changed.");
  if (operation === "art_delete") {
    await exclusive(folder, () => Store.remove(folder, file));
    return { structuredContent: { deleted: file } };
  }
  const script = await scriptOf(folder, input);
  if (operation === "art_inspect") {
    if (!script) return describe(folder, await Store.revision(dir, file));
    const result = await probe({ ...(await job(folder, current)), script }, signal);
    return { structuredContent: toJson({ file, ...result }) };
  }
  if (operation === "art_execute" && !script) throw problem("Pass a Python script or its path.");
  const changes =
    operation === "art_execute" || input.rebuild || input.edited || input.model !== undefined;
  if (!changes && "source" in current) {
    for (const [id, suffix] of [
      [current.source, ".blend"],
      [current.preview, ".glb"],
      [current.product, Store.extension(current.kind)],
    ] as const)
      // eslint-disable-next-line no-await-in-loop -- One large file in memory at a time.
      await Store.blob(dir, id, suffix);
    return describe(folder, current, {
      warnings: await exclusive(folder, () => Store.sync(folder)),
    });
  }
  if (input.fresh && current.imported && !current.model)
    throw problem("An imported asset has no preset to start from.");
  if (input.model && current.kind !== "animation") throw problem("Only a clip follows a model.");
  const target = input.model ? await rigged(dir, input.model, current.preset) : undefined;
  const draft = {
    ...current,
    loop: input.loop ?? current.loop,
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.edited ? { imported: true } : {}),
    ...(target ? { model: target.source, modelFile: target.file, rig: target.rig } : {}),
  };
  const { source, ...request } = await job(folder, draft);
  let scene = input.fresh ? undefined : source;
  if (input.edited) {
    const edited = await Store.read(dir, file + ".blend", 96 * 1024 * 1024);
    if (!edited?.length) throw problem("Save the edited copy at art/" + file + ".blend first.");
    scene = edited.toString("base64");
  }
  const output = await build(
    { ...request, ...(scene ? { source: scene } : {}), ...(script ? { script } : {}) },
    signal,
  );
  if (JSON.stringify(await Store.load(dir, file)) !== JSON.stringify(current))
    throw problem("Source changed during build.");
  const { rev, warnings } = await commit(folder, draft, output, request.model);
  return describe(folder, rev, { output: output.output, warnings });
}

export function tools(
  verify: (id: ThreadId, project: ProjectId) => Effect.Effect<{ folder: string }, ThreadError>,
  template: string,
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
        const task = io((signal) => execute({ folder, template }, name, input, signal));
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
      const { rev, warnings } = await commit(folder, draft, result);
      return describe(folder, rev, { warnings });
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
      await commit(folder, draft, output);
      return file;
    }),
  );
