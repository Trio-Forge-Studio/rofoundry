import { createHash, randomInt, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  Asset,
  AssetId,
  AssetSample,
  type AssetRevision,
  canContribute,
  type AssetRequest,
  type AssetSave,
  type AssetRef,
  type ImageGenerator,
  type CommunityItem,
  isWorktreeKind,
  type ProjectId,
  type ThreadId,
  ThreadError,
} from "@rofoundry/contracts";
import type { AssetUploadInput } from "@rofoundry/contracts/ipc";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Queue from "effect/Queue";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { problem } from "../threads/Conversation.ts";
import { decodePng, imagePreview } from "./ImagePng.ts";
import { communityPreview } from "./CommunityFile.ts";
import type { agentCatalog } from "../providers/Providers.ts";
import type { generate, inspect, keyedImageGenerators } from "./Providers.ts";
import type { uploadRobloxAsset } from "./RobloxAssets.ts";
import { uploadReceipt } from "./UploadReceipt.ts";

type Providers = {
  generate: typeof generate;
  inspect: typeof inspect;
  keyedImageGenerators: typeof keyedImageGenerators;
  catalog: Pick<ReturnType<typeof agentCatalog>, "chatGPT" | "resolveScriptModel" | "scriptModel">;
  upload: typeof uploadRobloxAsset;
  contribute?: (revision: AssetRevision, data: Buffer) => Effect.Effect<void>;
};
const decodeCatalog = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Asset)));
const decodeSample = Schema.decodeUnknownSync(Schema.fromJsonString(AssetSample));
const uuid = Schema.is(AssetId);
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const maxBytes = 32 * 1024 * 1024;
const attempt = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      cause instanceof ThreadError
        ? cause
        : problem(
            "Could not access these assets. Check the project's asset folder and available disk space.",
          ),
  });

async function read(path: string, limit: number) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > limit) throw problem("Invalid asset file.");
  return readFile(path);
}

function current(assets: readonly Asset[], ref: AssetRef) {
  const asset = assets.find((item) => item.id === ref.assetId);
  if (!asset || asset.revisions[0].version !== ref.version)
    throw problem("This revision is out of date. Reopen the asset to continue.");
  return asset;
}

function open(home: string, projectId: ProjectId, providers: Providers, work: Semaphore.Semaphore) {
  const directory = join(home, "projects", projectId, "assets");
  const catalog = join(directory, "catalog.json");
  const lock = Semaphore.makeUnsafe(1);
  const listeners = new Set<() => void>();
  const deleting = problem("This project is being deleted.");
  /** Set while the project is deleted. Nothing may create its folder again. */
  let closed = false;
  let stop = Deferred.makeUnsafe<never, ThreadError>();
  function path(id: string, extension: "json" | "bin" | "py") {
    if (!uuid(id)) throw problem("Invalid sample ID.");
    return join(directory, id + "." + extension);
  }
  async function metadata(id: string) {
    const sample = decodeSample((await read(path(id, "json"), 256 * 1024)).toString("utf8"));
    if (sample.id !== id) throw problem("Sample identity mismatch.");
    return sample;
  }
  async function bytes(sample: AssetSample) {
    const data = await read(path(sample.id, "bin"), maxBytes);
    if (data.length !== sample.bytes || digest(data) !== sample.sha256)
      throw problem("This file changed since generation. Generate a new version.");
    return data;
  }
  /** Models made before scripts were kept, and imported ones, have none. */
  async function script(id: string) {
    try {
      return (await read(path(id, "py"), 64 * 1024)).toString("utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    }
  }
  async function load() {
    if (closed) throw deleting;
    await mkdir(directory, { recursive: true });
    try {
      return decodeCatalog((await read(catalog, Number.MAX_SAFE_INTEGER)).toString("utf8"));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
      throw error;
    }
  }
  const list = attempt(load);
  const watch = Stream.callback<void>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const notify = () => {
            Queue.offerUnsafe(queue, undefined);
          };
          listeners.add(notify);
          notify();
          return notify;
        }),
        (notify) => Effect.sync(() => listeners.delete(notify)),
      ),
    { bufferSize: 1, strategy: "sliding" },
  ).pipe(Stream.mapEffect(() => list));

  const change = <A>(run: (assets: Asset[]) => Promise<A>) =>
    attempt(async () => {
      const assets = [...(await load())];
      const result = await run(assets);
      const temp = catalog + "." + randomUUID() + ".tmp";
      try {
        await writeFile(temp, JSON.stringify(assets), { flag: "wx", mode: 0o600, flush: true });
        await rename(temp, catalog);
      } finally {
        await rm(temp, { force: true });
      }
      for (const notify of listeners) notify();
      return result;
    }).pipe(Effect.uninterruptible, lock.withPermits(1));

  // Boards last for the session. Preserve every saved version and its reference chain.
  let cleaned = false;
  const collect = attempt(async () => {
    if (cleaned) return;
    const retained = new Set<string>();
    async function retain(id: string | undefined): Promise<void> {
      if (!id || retained.has(id)) return;
      retained.add(id);
      await retain((await metadata(id)).reference);
    }
    const revisions = (await load()).flatMap((asset) => asset.revisions);
    for (const revision of revisions) retained.add(revision.id);
    await Array.fromAsync(revisions, (revision) => retain(revision.reference));
    await Array.fromAsync(await readdir(directory), async (file) => {
      const id = file.split(".")[0]!;
      if (uuid(id) && !retained.has(id) && ["bin", "json", "py"].some((e) => file === id + "." + e))
        await rm(join(directory, file));
    });
    cleaned = true;
  }).pipe(Effect.uninterruptible, lock.withPermits(1));

  /** The connected image generators. The ChatGPT plan comes first because it bills no API key. */
  const imageGenerators = Effect.gen(function* () {
    const keyed = attempt((signal) => providers.keyedImageGenerators(projectId, signal));
    if (!(yield* providers.catalog.chatGPT)) return yield* keyed;
    const others = yield* keyed.pipe(Effect.orElseSucceed((): ImageGenerator[] => []));
    return ["chatgpt" as const, ...others];
  });

  /** A 3D model starts from the script of the sample in `revises`, or uses `written` as it is. */
  const generate = (
    request: AssetRequest,
    threadId?: ThreadId,
    { revises, written }: { revises?: string | undefined; written?: string | undefined } = {},
  ) =>
    Effect.gen(function* () {
      const choice =
        request.generator === "agent" && !written
          ? yield* providers.catalog.resolveScriptModel(request.model)
          : undefined;
      yield* collect;
      return yield* attempt(async (signal) => {
        const { generator, kind, prompt, reference, count } = request;
        const source = reference ? await metadata(reference) : undefined;
        const input = source
          ? {
              reference: {
                prompt: source.prompt,
                seed: source.seed,
                mime: source.mime,
                bytes: await bytes(source),
              },
            }
          : {};
        const previous = revises && (choice || written) ? await script(revises) : undefined;
        // The script draws its random details from the seed, so a revision keeps it.
        const kept = revises && previous ? (await metadata(revises)).seed : undefined;
        return Array.fromAsync({ length: count }, async () => {
          signal.throwIfAborted();
          const seed = kept ?? randomInt(1, 2 ** 31);
          const output = await providers.generate(
            generator,
            {
              projectId,
              kind,
              prompt,
              seed,
              ...input,
              ...(written ? { script: written } : previous && { previous }),
              ...(choice && { agent: { cwd: directory, model: choice } }),
            },
            signal,
          );
          const { bytes: data, model, mime, preview, name } = output;
          const valid =
            kind === "model"
              ? mime === "model/fbx" || mime === "model/gltf-binary"
              : kind === "music" || kind === "sound"
                ? mime === "audio/mpeg" || mime === "audio/wav"
                : mime === "image/png";
          if (
            !valid ||
            !data.length ||
            data.length > maxBytes ||
            preview.length > 160 * 1024 ||
            (preview && !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(preview))
          )
            throw problem("The generator returned an invalid file or preview.");
          const id = randomUUID();
          const sample = AssetSample.make({
            id,
            name,
            kind,
            prompt,
            seed,
            generator,
            mime,
            model,
            preview,
            sha256: digest(data),
            bytes: data.length,
            createdAt: new Date().toISOString(),
            ...(threadId ? { threadId } : {}),
            ...(reference ? { reference } : {}),
          });
          await writeFile(path(id, "bin"), data, { flag: "wx", mode: 0o600, signal });
          if (output.script)
            await writeFile(path(id, "py"), output.script, { flag: "wx", mode: 0o600, signal });
          await writeFile(path(id, "json"), JSON.stringify(sample), {
            flag: "wx",
            mode: 0o600,
            signal,
          });
          return sample;
        });
      });
    }).pipe(work.withPermits(1), Effect.raceFirst(Effect.suspend(() => Deferred.await(stop))));

  const save = (items: readonly AssetSave[]) =>
    change(async (assets) => {
      const saved: Asset[] = [];
      await Array.fromAsync(items, async ({ sampleId, name, previous }) => {
        if (assets.some((a) => a.revisions.some((r) => r.id === sampleId)))
          throw problem("This variation is already in the catalog.");
        const sample = await metadata(sampleId);
        await bytes(sample);
        const prior = previous ? current(assets, previous) : undefined;
        if (prior && prior.kind !== sample.kind)
          throw problem("A revision must keep the original asset type.");
        const revision: AssetRevision = {
          ...sample,
          name,
          version: (prior?.revisions[0].version ?? 0) + 1,
          status: sample.threadId ? "review" : "draft",
        };
        const asset: Asset = {
          id: prior?.id ?? randomUUID(),
          name,
          kind: sample.kind,
          favorite: prior?.favorite ?? false,
          revisions: [revision, ...(prior?.revisions ?? [])],
        };
        if (prior) assets.splice(assets.indexOf(prior), 1);
        assets.unshift(asset);
        saved.push(asset);
      });
      return saved;
    });

  const importCommunity = (item: CommunityItem, data: Buffer, threadId?: ThreadId) =>
    change(async (assets) => {
      if (item.status !== "approved")
        throw problem("Only approved community assets can be imported.");
      if (isWorktreeKind(item.kind)) throw problem("Choose a worktree to import this asset.");
      const preview = communityPreview(item, data);
      for (const asset of assets) {
        const existing = asset.revisions.find((revision) => revision.communityId === item.id);
        if (!existing) continue;
        if (existing.sha256 !== item.sha256) throw problem("The community file changed.");
        return bytes(existing).then(() => asset);
      }
      const id = randomUUID();
      const sample = AssetSample.make({
        id,
        name: item.name,
        kind: item.kind,
        prompt: "Imported from the community library",
        seed: 0,
        generator: "community",
        communityId: item.id,
        ...(item.sourceUrl && { sourceUrl: item.sourceUrl }),
        mime: item.mime,
        model: "Community",
        preview,
        sha256: item.sha256,
        bytes: item.bytes,
        createdAt: new Date().toISOString(),
        ...(threadId ? { threadId } : {}),
      });
      await writeFile(path(id, "bin"), data, { flag: "wx", mode: 0o600 });
      await writeFile(path(id, "json"), JSON.stringify(sample), { flag: "wx", mode: 0o600 });
      const asset: Asset = {
        id: randomUUID(),
        name: sample.name,
        kind: sample.kind,
        favorite: false,
        revisions: [{ ...sample, version: 1, status: threadId ? "review" : "draft" }],
      };
      assets.unshift(asset);
      return asset;
    });

  const importImage = ({
    filename,
    name,
    kind,
    data,
  }: {
    filename: string;
    name: string;
    kind: "image" | "icon" | "thumbnail";
    data: string;
  }) =>
    change(async (assets) => {
      const raw = Buffer.from(data, "base64");
      const raster = raw.length <= 8 * 1024 * 1024 ? decodePng(raw) : undefined;
      if (!raster)
        throw new ThreadError({
          operation: "importImage",
          reason:
            "Choose a valid PNG up to 8 MiB, 4096 pixels per side and 4,194,304 pixels total.",
        });
      const id = randomUUID();
      const sample = AssetSample.make({
        id,
        name,
        kind,
        prompt: filename,
        generator: "import",
        model: "",
        seed: 0,
        mime: "image/png",
        preview: imagePreview(raster),
        sha256: digest(raw),
        bytes: raw.length,
        createdAt: new Date().toISOString(),
      });
      await writeFile(path(id, "bin"), raw, { flag: "wx", mode: 0o600 });
      await writeFile(path(id, "json"), JSON.stringify(sample), { flag: "wx", mode: 0o600 });
      const asset: Asset = {
        id: randomUUID(),
        name,
        kind,
        favorite: false,
        revisions: [{ ...sample, version: 1, status: "draft" }],
      };
      assets.unshift(asset);
      return asset;
    });
  const renameAsset = (id: string, name: string) =>
    change(async (assets) => {
      const index = assets.findIndex((a) => a.id === id);
      const asset = assets[index];
      if (!asset) throw problem("This asset is no longer available.");
      const [head, ...history] = asset.revisions;
      assets[index] = { ...asset, name, revisions: [{ ...head, name }, ...history] };
    });
  const favorite = (id: string, value: boolean) =>
    change(async (assets) => {
      const index = assets.findIndex((a) => a.id === id);
      if (index < 0) throw problem("Asset not found.");
      assets[index] = { ...assets[index]!, favorite: value };
    });
  const update = <T>(
    ref: AssetRef,
    run: (revision: AssetRevision) => Promise<{ revision: AssetRevision; result: T }>,
  ) =>
    change(async (assets) => {
      const asset = current(assets, ref);
      const [head, ...history] = asset.revisions;
      const { revision, result } = await run(head);
      assets[assets.indexOf(asset)] = { ...asset, revisions: [revision, ...history] };
      return result;
    });
  const accept = (ref: AssetRef, contribute = false) =>
    update(ref, async (head) => {
      if (head.status !== "draft" && head.status !== "review")
        throw problem("This revision was already accepted.");
      const data = await bytes(head);
      const revision: AssetRevision = { ...head, status: "accepted" };
      return { revision, result: { revision, data } };
    }).pipe(
      Effect.tap(({ revision, data }) =>
        contribute && canContribute(revision) && providers.contribute
          ? providers.contribute(revision, data)
          : Effect.void,
      ),
      Effect.map(({ revision }) => revision),
    );
  const latest = (ref: AssetRef) =>
    attempt(async () => current(await load(), ref).revisions[0]).pipe(lock.withPermits(1));
  const exact = (head: AssetRevision, input: AssetUploadInput) => {
    if (
      projectId !== input.projectId ||
      head.status === "uploaded" ||
      input.sha256 !== head.sha256 ||
      input.kind !== head.kind ||
      input.name !== head.name
    )
      throw problem("Accept this exact revision before uploading.");
  };
  /** Accepts the revision if needed, then uploads it. A failed upload leaves it accepted. */
  const upload = Effect.fnUntraced(function* (input: AssetUploadInput) {
    const ref = { assetId: input.assetId, version: input.version };
    const revision = yield* latest(ref);
    yield* attempt(async () => exact(revision, input));
    if (revision.status !== "accepted") yield* accept(ref, input.contribute);
    return yield* update(ref, async (head) => {
      exact(head, input);
      const { creatorType, creatorId, apiKey, again } = input;
      const robloxId = await providers.upload(
        {
          bytes: await bytes(head),
          mime: head.mime,
          name: head.name,
          creatorType,
          creatorId,
          apiKey,
          again,
        },
        uploadReceipt(home, projectId, head.id, { type: creatorType, id: creatorId }),
      );
      const uploaded = { ...head, status: "uploaded" as const, robloxId };
      return { revision: uploaded, result: uploaded };
    });
  });
  const file = (id: string) =>
    attempt(async () => {
      const sample = await metadata(id);
      return { mime: sample.mime, data: (await bytes(sample)).toString("base64") };
    });
  /** Stops the generations and closes the store for `erase`. It opens again if that fails. */
  const close = <A, E, R>(erase: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      closed = true;
      return Deferred.fail(stop, deleting);
    }).pipe(
      Effect.andThen(lock.withPermits(1)(erase)),
      Effect.onError(() =>
        Effect.sync(() => {
          closed = false;
          stop = Deferred.makeUnsafe();
        }),
      ),
    );
  const readScript = (id: string) => attempt(() => script(id));
  const inspect = (id: string) =>
    attempt(async (signal) => {
      const sample = await metadata(id);
      if (sample.mime !== "model/fbx" && sample.mime !== "model/gltf-binary")
        throw problem("Only 3D models can be inspected.");
      const data = (await bytes(sample)).toString("base64");
      return providers.inspect({ mime: sample.mime, data }, signal);
    });
  return {
    close,
    watch,
    list,
    imageGenerators,
    generate,
    readScript,
    inspect,
    save,
    importImage,
    renameAsset,
    importCommunity,
    favorite,
    accept,
    latest,
    upload,
    file,
  };
}

export function make(home: string, providers: Providers) {
  const stores = new Map<ProjectId, ReturnType<typeof open>>();
  const work = Semaphore.makeUnsafe(2);
  function forProject(projectId: ProjectId) {
    if (!uuid(projectId)) throw problem("Invalid asset project.");
    let store = stores.get(projectId);
    if (!store) {
      store = open(home, projectId, providers, work);
      stores.set(projectId, store);
    }
    return store;
  }
  return {
    forProject,
    /** Runs `erase` with nothing able to write to the project's assets. */
    remove: <A, E, R>(projectId: ProjectId, erase: Effect.Effect<A, E, R>) =>
      forProject(projectId)
        .close(erase)
        .pipe(Effect.tap(() => Effect.sync(() => stores.delete(projectId)))),
    get scriptModel() {
      return providers.catalog.scriptModel;
    },
  };
}
