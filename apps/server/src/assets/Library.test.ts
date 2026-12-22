import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AssetRequest,
  ProjectId,
  ThreadId,
  ThreadError,
  type Asset,
  CommunityItem,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { expect, it, onTestFinished, vi } from "vitest";
import { agentCatalog } from "../providers/Providers.ts";
import { make } from "./Library.ts";
import { encodePng } from "./ImagePng.ts";
import { uploadRobloxAsset } from "./RobloxAssets.ts";
import { validateCommunityFile } from "./CommunityFile.ts";

const run = Effect.runPromise;
const request = { kind: "icon", generator: "openai", prompt: "Rising tide", count: 1 } as const;
async function setup() {
  const home = await mkdtemp(join(tmpdir(), "rofoundry-assets-"));
  onTestFinished(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const projectId = ProjectId.make(randomUUID());
  const upload = vi.fn<typeof uploadRobloxAsset>(async () => "2345");
  const contribute = vi.fn(() => Effect.void);
  const restart = () =>
    make(home, {
      catalog: agentCatalog(),
      upload,
      contribute,
      inspect: () => Promise.reject(new Error("unused")),
      keyedImageGenerators: () => Promise.reject(new Error("unused")),
      generate: async (_generator, input) => ({
        bytes: Buffer.from(String(input.seed)),
        name: "Tide",
        mime: "image/png",
        model: "offline",
        preview: "",
      }),
    });
  const hub = restart();
  const store = hub.forProject(projectId);
  const scope = join(home, "projects", projectId, "assets");
  const propose = (asset: Asset) => ({
    projectId,
    assetId: asset.id,
    version: asset.revisions[0].version,
    name: asset.name,
    kind: asset.kind,
    sha256: asset.revisions[0].sha256,
    creatorType: "user" as const,
    creatorId: "123",
    apiKey: "private-key",
    contribute: false,
  });
  async function draft() {
    const samples = await run(store.generate(request));
    const saved = await run(store.save([{ sampleId: samples[0]!.id, name: "Tide" }]));
    return saved[0]!;
  }
  return { projectId, store, hub, scope, upload, restart, draft, propose, contribute };
}

const png = encodePng({ width: 1, height: 1, pixels: Uint8Array.of(1, 2, 3, 255) });
it("imports a local PNG privately and keeps the renamed draft and original bytes after restart", async () => {
  const { store, restart, projectId, propose, contribute } = await setup();
  const input = {
    filename: "Original.png",
    name: "Original",
    kind: "image" as const,
    data: png.toString("base64"),
  };
  await expect(run(store.importImage({ ...input, data: "YWJj" }))).rejects.toThrow(/valid PNG/);
  const asset = await run(store.importImage(input));
  expect(asset.revisions[0]).toMatchObject({ status: "draft", generator: "import" });
  await run(store.renameAsset(asset.id, "New name"));
  const next = restart().forProject(projectId);
  const [saved] = await run(next.list);
  expect(saved?.name).toBe("New name");
  expect(saved?.revisions[0].prompt).toBe("Original.png");
  expect(saved?.revisions[0].name).toBe("New name");
  expect((await run(next.file(asset.revisions[0].id))).data).toEqual(input.data);
  await run(next.accept(propose(saved!), true));
  expect(contribute).not.toHaveBeenCalled();
  await run(next.upload(propose(saved!)));
});

function community(data: Buffer = png): CommunityItem {
  return {
    id: randomUUID(),
    kind: "icon",
    name: "Shell",
    tags: "",
    mime: "image/png",
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    createdAt: new Date().toISOString(),
    status: "approved",
    mine: false,
    favorite: false,
    reported: false,
    uses: 0,
  };
}

it("keeps a single community copy per project through concurrent imports, acceptance and restart", async () => {
  const { store, projectId, restart, contribute, propose, hub } = await setup();
  const item = community();
  const [asset, duplicate] = await Promise.all([
    run(store.importCommunity(item, png)),
    run(store.importCommunity(item, png)),
  ]);
  expect(asset).toEqual(duplicate);
  expect(asset.id).not.toBe(item.id);
  const revision = asset.revisions[0];
  expect(revision).toMatchObject({
    communityId: item.id,
    generator: "community",
    status: "draft",
    version: 1,
  });
  expect(revision.preview).toMatch(/^data:image\/png/);
  expect(revision.robloxId).toBeUndefined();
  await run(store.accept(propose(asset), true));
  expect(contribute).not.toHaveBeenCalled();
  const reopened = restart().forProject(projectId);
  const again = await run(reopened.importCommunity(item, png));
  expect(again.id).toBe(asset.id);
  expect(again.revisions[0].status).toBe("accepted");
  expect(await run(reopened.list)).toEqual([again]);
  expect(await run(reopened.file(revision.id))).toEqual({
    mime: item.mime,
    data: png.toString("base64"),
  });
  const threadId = ThreadId.make(randomUUID());
  const other = await run(
    hub.forProject(ProjectId.make(randomUUID())).importCommunity(item, png, threadId),
  );
  expect(other.id).not.toBe(asset.id);
  expect(other.revisions[0]).toMatchObject({ status: "review", threadId });
});

it("rejects native Roblox models at the community metadata boundary", () => {
  expect(
    Schema.is(CommunityItem)({
      ...community(),
      kind: "model",
      mime: "application/x-roblox-model",
      nativeVfx: { module: "RainFX", preset: 12 },
    }),
  ).toBe(false);
});

it("rejects unapproved, damaged, and mislabeled files before saving", async () => {
  const { store } = await setup();
  const item = community();
  const invalid: CommunityItem[] = [
    { ...item, status: "pending" },
    { ...item, bytes: 1 },
    { ...item, sha256: "0".repeat(64) },
    { ...item, kind: "sound" },
    { ...item, mime: "audio/mpeg" },
  ];
  await Promise.all(
    invalid.map((bad) =>
      expect(run(store.importCommunity(bad, png))).rejects.toBeInstanceOf(ThreadError),
    ),
  );
  const script = Buffer.from("print(1)");
  await expect(run(store.importCommunity(community(script), script))).rejects.toBeInstanceOf(
    ThreadError,
  );
  expect(await run(store.list)).toEqual([]);
});

it("checks GLB chunk boundaries and rejects external resources or scripts", () => {
  function glb(extra: object) {
    const json = JSON.stringify({ asset: { version: "2.0" }, ...extra });
    const data = Buffer.alloc(20 + Math.ceil(json.length / 4) * 4, 32);
    data.write("glTF");
    data.writeUInt32LE(2, 4);
    data.writeUInt32LE(data.length, 8);
    data.writeUInt32LE(data.length - 20, 12);
    data.write("JSON" + json, 16);
    return data;
  }
  const validate = (data: Buffer) =>
    validateCommunityFile({ ...community(data), kind: "model", mime: "model/gltf-binary" }, data);
  validate(glb({}));
  for (const data of [
    glb({}).subarray(0, -1),
    glb({ buffers: [{ uri: "../local" }] }),
    glb({ images: [{ uri: "https://example.com/image" }] }),
    glb({ script: "print(1)" }),
  ])
    expect(() => validate(data)).toThrow(ThreadError);
});

it("contributes only newly accepted, eligible files when sharing is enabled", async () => {
  const { store, draft, propose, contribute } = await setup();
  const privateAsset = await draft();
  await run(store.accept(propose(privateAsset), false));
  const [sample] = await run(
    store.generate({ ...request, reference: privateAsset.revisions[0].id }),
  );
  const [variation] = await run(store.save([{ sampleId: sample!.id, name: "Variation" }]));
  await run(store.accept(propose(variation!), true));
  const asset = await draft();
  expect(contribute).not.toHaveBeenCalled();
  await run(store.accept(propose(asset), true));
  await expect(run(store.accept(propose(asset), true))).rejects.toThrow(/already accepted/);
  expect(contribute).toHaveBeenCalledExactlyOnceWith(
    { ...asset.revisions[0], status: "accepted" },
    Buffer.from(String(asset.revisions[0].seed)),
  );
});

it.each(["local", "blender"] as const)(
  "keeps saved %s presets readable, out of the community and out of new requests",
  async (generator) => {
    const { draft, scope, restart, projectId, propose, contribute } = await setup();
    const asset = await draft();
    const preset: Asset = {
      ...asset,
      revisions: [{ ...asset.revisions[0], generator }],
    };
    await writeFile(join(scope, "catalog.json"), JSON.stringify([preset]));
    const store = restart().forProject(projectId);
    expect(await run(store.list)).toEqual([preset]);
    await run(store.accept(propose(preset), true));
    expect(contribute).not.toHaveBeenCalled();
    expect(Schema.is(AssetRequest)({ ...request, generator })).toBe(false);
  },
);

it("loads a catalog with a saved Meshy model after restart", async () => {
  const { draft, scope, restart, projectId } = await setup();
  const asset = await draft();
  const model = {
    ...asset,
    kind: "model",
    revisions: [
      { ...asset.revisions[0], kind: "model", generator: "meshy", mime: "model/gltf-binary" },
    ],
  };
  await writeFile(join(scope, "catalog.json"), JSON.stringify([model]));
  expect(await run(restart().forProject(projectId).list)).toEqual([model]);
});

it("only accepts model selections on agent 3D requests", () => {
  const decode = Schema.decodeUnknownSync(AssetRequest);
  const agent = { ...request, kind: "model", generator: "agent" };
  const model = { provider: "codex", model: "custom", effort: "medium" };
  expect(decode(agent)).toEqual(agent);
  expect(decode({ ...agent, model }).model).toEqual(model);
  for (const invalid of [
    { ...request, model },
    { ...agent, generator: "openai", model },
    { ...agent, kind: "icon" },
  ])
    expect(() => decode(invalid)).toThrow(Schema.SchemaError);
});

it("asks for a 3D model when an agent request has no choice or default", async () => {
  const { store } = await setup();
  const result = await run(
    Effect.flip(store.generate({ ...request, kind: "model", generator: "agent" })),
  );
  expect(result.reason).toContain("Choose a 3D model");
});

it("rejects new Meshy model requests", () => {
  const model = { ...request, kind: "model" };
  expect(Schema.is(AssetRequest)({ ...model, generator: "agent" })).toBe(true);
  expect(Schema.is(AssetRequest)({ ...model, generator: "meshy" })).toBe(false);
});

it("saves only kept variations, records the author and retains referenced files on restart", async () => {
  const { store, restart, projectId, scope } = await setup();
  const thread = ThreadId.make(randomUUID());
  const batch = await run(store.generate({ ...request, count: 2 }));
  expect(await run(store.list)).toEqual([]);
  const reference = batch[0]!.id;
  const [sample] = await run(store.generate({ ...request, reference }, thread));
  const [asset] = await run(store.save([{ name: "Proposal", sampleId: sample!.id }]));
  expect(asset!.revisions[0]).toMatchObject({
    status: "review",
    threadId: thread,
    reference,
    version: 1,
    model: "offline",
    prompt: request.prompt,
  });
  await run(store.favorite(asset!.id, true));
  const next = restart().forProject(projectId);
  await run(next.generate(request));
  expect(await run(next.list)).toEqual([{ ...asset, favorite: true }]);
  expect((await run(next.file(reference))).data).toEqual(
    Buffer.from(String(batch[0]!.seed)).toString("base64"),
  );
  await expect(readFile(join(scope, batch[1]!.id + ".bin"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("isolates projects and rolls back an entire keep operation if a sample is invalid", async () => {
  const { hub, store } = await setup();
  const other = hub.forProject(ProjectId.make(randomUUID()));
  const [sample] = await run(store.generate(request));
  const item = { sampleId: sample!.id, name: "Icon" };
  await expect(run(other.file(item.sampleId))).rejects.toThrow();
  await expect(run(other.save([item]))).rejects.toThrow();
  await expect(run(store.save([item, item]))).rejects.toThrow(/already in the catalog/);
  expect(await run(store.list)).toEqual([]);
  await expect(run(store.file("../catalog"))).rejects.toThrow(/Invalid sample/);
  expect(await run(store.save([item]))).toHaveLength(1);
});

it("rejects stale changes and starts a fresh draft after a previously approved revision", async () => {
  const { store, draft, propose, upload } = await setup();
  const original = await draft();
  const previous = propose(original);
  await run(store.accept(previous));
  const [a, b] = await run(store.generate({ ...request, count: 2 }));
  const [updated] = await run(store.save([{ previous, sampleId: a!.id, name: "Tide II" }]));
  expect(updated!.revisions.map((r) => [r.version, r.status])).toEqual([
    [2, "draft"],
    [1, "accepted"],
  ]);
  await expect(run(store.save([{ previous, sampleId: b!.id, name: "Conflict" }]))).rejects.toThrow(
    /out of date/,
  );
  await expect(run(store.accept(previous))).rejects.toThrow(/out of date/);
  await expect(run(store.upload(previous))).rejects.toThrow(/out of date/);
  expect(upload).not.toHaveBeenCalled();
});

it("fails closed if a file is replaced before acceptance or upload", async () => {
  const { store, scope, draft, upload, propose } = await setup();
  const asset = await draft();
  const input = propose(asset);
  const file = join(scope, asset.revisions[0].id + ".bin");
  const data = await readFile(file);
  await writeFile(file, "changed");
  await expect(run(store.accept(input))).rejects.toThrow(/file changed/);
  await writeFile(file, data);
  await run(store.accept(input));
  await writeFile(file, "changed again");
  await expect(run(store.upload(input))).rejects.toThrow(/file changed/);
  expect(upload).not.toHaveBeenCalled();
});

it("binds approval to name, type, project and digest, serializes duplicate submissions and saves only the ID", async () => {
  const { store, draft, upload, scope, propose, projectId, restart } = await setup();
  const input = propose(await draft());
  await Promise.all(
    [
      { name: "Changed" },
      { kind: "music" },
      { projectId: ProjectId.make(randomUUID()) },
      { sha256: "0".repeat(64) },
    ].map((change) =>
      expect(run(store.upload({ ...input, ...change }))).rejects.toThrow(/exact revision/),
    ),
  );
  expect(upload).not.toHaveBeenCalled();
  expect((await run(store.list))[0]!.revisions[0].status).toBe("draft");
  const results = await Promise.allSettled([run(store.upload(input)), run(store.upload(input))]);
  expect(results.filter((r) => r.status === "fulfilled")).toEqual([
    { status: "fulfilled", value: expect.objectContaining({ robloxId: "2345" }) },
  ]);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(await readFile(join(scope, "catalog.json"), "utf8")).not.toContain(input.apiKey);
  const [saved] = await run(restart().forProject(projectId).list);
  expect(saved!.revisions[0]).toMatchObject({ status: "uploaded", robloxId: "2345" });
});

it("accepts and shares a draft in the same step as its upload, and keeps it accepted for a retry", async () => {
  const { store, draft, propose, upload, contribute } = await setup();
  const input = { ...propose(await draft()), contribute: true };
  upload.mockRejectedValueOnce(new Error("offline"));
  await expect(run(store.upload(input))).rejects.toThrow();
  expect((await run(store.list))[0]!.revisions[0].status).toBe("accepted");
  expect(await run(store.upload(input))).toMatchObject({ status: "uploaded", robloxId: "2345" });
  expect(contribute).toHaveBeenCalledTimes(1);
});

it("keeps the Roblox ID when the catalog cannot be saved after the upload", async () => {
  const { store, draft, propose, projectId, restart, scope, upload } = await setup();
  const input = propose(await draft());
  const catalog = join(scope, "catalog.json");
  upload.mockImplementation(uploadRobloxAsset);
  using fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    await rename(catalog, `${catalog}.kept`);
    await mkdir(catalog);
    return Response.json({ path: "operations/one", done: true, response: { assetId: 2345 } });
  });
  await expect(run(store.upload(input))).rejects.toThrow(/Could not access/);
  await rm(catalog, { recursive: true });
  await rename(`${catalog}.kept`, catalog);
  expect(await run(restart().forProject(projectId).upload(input))).toMatchObject({
    status: "uploaded",
    robloxId: "2345",
  });
  expect(fetch).toHaveBeenCalledOnce();
});

it("stops a generation and never writes to the folder of a deleted project again", async () => {
  const home = await mkdtemp(join(tmpdir(), "rofoundry-assets-"));
  onTestFinished(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const projectId = ProjectId.make(randomUUID());
  const started = Promise.withResolvers<AbortSignal>();
  const hub = make(home, {
    catalog: agentCatalog(),
    upload: vi.fn(),
    inspect: vi.fn(),
    keyedImageGenerators: vi.fn(),
    generate: (_generator, _input, signal) => {
      started.resolve(signal);
      return new Promise(() => {});
    },
  });
  const store = hub.forProject(projectId);
  const generation = run(Effect.flip(store.generate(request)));
  const signal = await started.promise;

  const failure = Effect.fail(new ThreadError({ reason: "In use" }));
  await expect(run(hub.remove(projectId, failure))).rejects.toThrow("In use");
  expect((await generation).message).toContain("being deleted");
  expect(signal.aborted).toBe(true);
  // The failed deletion left the assets usable.
  expect(await run(store.list)).toEqual([]);

  const folder = join(home, "projects", projectId);
  await run(
    hub.remove(
      projectId,
      Effect.promise(() => rm(folder, { recursive: true })),
    ),
  );
  const late = [store.list, store.renameAsset(randomUUID(), "Late"), store.generate(request)];
  for (const { message } of await Promise.all(late.map((action) => run(Effect.flip(action)))))
    expect(message).toContain("being deleted");
  await expect(readFile(folder)).rejects.toThrow("ENOENT");
  // A backup of the game keeps its ID, so the user can open it again.
  expect(await run(hub.forProject(projectId).list)).toEqual([]);
});
