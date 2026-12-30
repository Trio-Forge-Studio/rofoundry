import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ProjectId,
  ThreadId,
  type AssetRequest,
  type AssetSourcing,
  type ImageGenerator,
  type CommunityItem,
  communityPath,
  vfxGuideExample,
  vfxMime,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { importAnimation } from "../art/Art.ts";
import * as Gateway from "../mcp/Gateway.ts";
import { assetTools } from "./AssetTools.ts";
import type { Input, Output } from "./Generate.ts";
import type { ModelFile } from "./Script.ts";
import { agentCatalog } from "../providers/Providers.ts";
import { make } from "./Library.ts";
import * as Account from "../account/Account.ts";
import { encodePng } from "./ImagePng.ts";
import { problem } from "../threads/Conversation.ts";

vi.mock("../art/Art.ts", () => ({
  importAnimation: vi.fn((_folder: string, slug: string, _bytes: Buffer) => Effect.succeed(slug)),
}));

const preview = "data:image/png;base64,cHJldmlldw==";
const assetName = "Wooden sign";
const model = "local fixture";
const robloxId = "12345";
const facts = {
  meshes: 2,
  triangles: 40,
  largestMesh: { name: "Top", triangles: 28 },
  materials: 1,
  size: [2, 2, 1],
} as const;

async function fixture(request?: typeof fetch) {
  const folder = await mkdtemp(join(tmpdir(), "rofoundry asset tools "));
  onTestFinished(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
  const generate = vi.fn((_generator: AssetRequest["generator"], input: Input): Promise<Output> =>
    Promise.resolve({
      name: assetName,
      model,
      bytes: Buffer.from("asset bytes"),
      mime:
        input.kind === "model"
          ? "model/fbx"
          : input.kind === "sound" || input.kind === "music"
            ? "audio/mpeg"
            : "image/png",
      preview,
    } satisfies Output),
  );
  const upload = vi.fn(() => Promise.resolve(robloxId));
  const inspect = vi.fn((_file: ModelFile) => Promise.resolve({ sheet: "c2hlZXQ=", facts }));
  const catalog = agentCatalog(() =>
    Effect.succeed({
      status: "connected",
      runtimePath: "",
      plan: "ChatGPT Plus",
      limits: [],
      version: "",
      models: [
        { id: "visible", name: "Visible" },
        { id: "secret", name: "Secret" },
      ],
    }),
  );
  const keyedImageGenerators = vi.fn((): Promise<ImageGenerator[]> =>
    Promise.resolve(["openai", "google"]),
  );
  const library = make(folder, { catalog, generate, inspect, keyedImageGenerators, upload });
  const community = Account.make({
    origin: "https://cloud.example",
    store: { read: Effect.succeed("session"), write: () => Effect.void, remove: Effect.void },
    request: request ?? (async () => new Response(null, { status: 503 })),
  }).community;
  const settings: { assetSourcing: AssetSourcing } = { assetSourcing: "generate" };
  const projectId = ProjectId.make(randomUUID());
  const threadId = ThreadId.make(randomUUID());
  const check = (
    run: (gateway: Effect.Success<ReturnType<typeof Gateway.make>>) => Promise<void>,
  ) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(Gateway.make(folder, assetTools(library, community, settings)), (gateway) =>
          Effect.promise(() => run(gateway)),
        ),
      ),
    );
  return {
    check,
    community,
    settings,
    catalog,
    generate,
    inspect,
    keyedImageGenerators,
    upload,
    store: library.forProject(projectId),
    projectId,
    threadId,
    folder,
  };
}

function communityFixture(
  kind: CommunityItem["kind"],
  name: string,
  mime: CommunityItem["mime"],
  data: Buffer,
) {
  const item = {
    id: randomUUID(),
    name,
    tags: "",
    kind,
    mime,
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    createdAt: new Date().toISOString(),
    status: "approved" as CommunityItem["status"],
    mine: false,
    favorite: false,
    reported: false,
    uses: 0,
  } satisfies CommunityItem;
  const ready = fixture(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/browse"))
      return Response.json({ items: [item], canReview: false, nextOffset: null });
    expect(url.search === "" || url.search === "?intent=import").toBe(true);
    return new Response(new Uint8Array(data), {
      headers: {
        "x-community-item": encodeURIComponent(JSON.stringify(item)),
        "content-length": String(item.bytes),
        "content-type": item.mime,
      },
    });
  });
  return { item, ready };
}

function glb(document: object, binary?: Buffer) {
  const json = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, ...document }));
  const size = Math.ceil(json.length / 4) * 4;
  const end = 20 + size;
  const data = Buffer.alloc(end + (binary ? 8 + binary.length : 0), 0x20);
  data.write("glTF");
  data.writeUInt32LE(2, 4);
  data.writeUInt32LE(data.length, 8);
  data.writeUInt32LE(size, 12);
  data.write("JSON", 16);
  json.copy(data, 20);
  if (binary) {
    data.writeUInt32LE(binary.length, end);
    data.write("BIN\0", end + 4);
    binary.copy(data, end + 8);
  }
  return data;
}

it("imports searched VFX into the turn's worktree once and preserves local edits", async () => {
  const document = { ...vfxGuideExample, name: "Green fire" };
  const data = Buffer.from(JSON.stringify(document));
  const { item, ready } = communityFixture("vfx", document.name, vfxMime, data);
  const { check, settings, folder, projectId, threadId, community } = await ready;
  settings.assetSourcing = "hybrid";
  const file = "green-fire.vfx.json";
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, threadId, folder });
    expect(await call(turn, "community_search", { kind: "rig", query: "bird" })).toMatchObject({
      error: { code: -32602 },
    });
    await call(turn, "community_search", { kind: item.kind, query: "fire" });
    expect(await call(turn, "community_import", { id: item.id })).toMatchObject({
      result: { structuredContent: { file: "vfx/" + file } },
    });
    expect(await call(turn, "community_import", { id: item.id })).toMatchObject({
      result: { isError: true },
    });
  });
  const path = join(folder, "vfx", file);
  expect(await readFile(path)).toEqual(data);
  const add = () => Effect.runPromise(community.importWorktree(folder, item.id, "vfx"));
  expect(await add()).toBe(file);
  await expect(
    Effect.runPromise(community.importWorktree(folder, item.id, "animation")),
  ).rejects.toMatchObject({ reason: expect.stringContaining("invalid response") });
  await writeFile(path, "local edit");
  await expect(add()).rejects.toMatchObject({ reason: expect.stringContaining("already exists") });
  expect(await readFile(path, "utf8")).toBe("local edit");
  data[0] = 0;
  await expect(add()).rejects.toMatchObject({
    reason: expect.stringContaining("invalid response"),
  });
});

it("previews and imports approved animation GLBs and passes verified bytes to art", async () => {
  const keyframes = Buffer.alloc(32);
  keyframes.writeFloatLE(1, 4);
  keyframes.writeFloatLE(0.5, 20);
  const data = glb(
    {
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: "Preview node" }],
      animations: [
        {
          name: "Wave",
          channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
          samplers: [{ input: 0, output: 1 }],
        },
      ],
      buffers: [{ byteLength: keyframes.length }],
      bufferViews: [
        { buffer: 0, byteLength: 8 },
        { buffer: 0, byteOffset: 8, byteLength: 24 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
        { bufferView: 1, componentType: 5126, count: 2, type: "VEC3" },
      ],
    },
    keyframes,
  );
  const { item, ready } = communityFixture(
    "animation",
    "Salut, Héloïse!",
    "model/gltf-binary",
    data,
  );
  const { check, settings, folder, projectId, threadId, community } = await ready;
  settings.assetSourcing = "hybrid";
  expect(await Effect.runPromise(community.preview(item.id))).toEqual({
    mime: item.mime,
    data: data.toString("base64"),
  });
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, threadId, folder });
    await call(turn, "community_search", { kind: item.kind, query: "wave" });
    expect(await call(turn, "community_import", { id: item.id })).toMatchObject({
      result: { structuredContent: { file: "salut-heloise" } },
    });
    expect(await call(turn, "community_import", { id: item.id })).toMatchObject({
      result: { isError: true },
    });
  });
  expect(importAnimation).toHaveBeenCalledExactlyOnceWith(folder, "salut-heloise", data);

  const add = () => Effect.runPromise(community.importWorktree(folder, item.id, "animation"));
  item.status = "pending";
  await expect(add()).rejects.toMatchObject({
    reason: expect.stringContaining("invalid response"),
  });
  item.status = "approved";
  data[0] = 0;
  await expect(add()).rejects.toMatchObject({
    reason: expect.stringContaining("invalid response"),
  });
  expect(importAnimation).toHaveBeenCalledTimes(1);
});

it.each([
  { document: {}, mime: "model/gltf-binary" },
  { document: { animations: [{ name: "Wave" }] }, mime: "model/fbx" },
  {
    document: {
      animations: [{ name: "Wave" }],
      buffers: [{ uri: "https://example.com/mesh.bin" }],
    },
    mime: "model/gltf-binary",
  },
] as const)("rejects an invalid animation preview ($mime)", async ({ document, mime }) => {
  const { item, ready } = communityFixture("animation", "Wave", mime, glb(document));
  const { community, folder } = await ready;
  await expect(Effect.runPromise(community.preview(item.id))).rejects.toMatchObject({
    reason: expect.stringMatching(/format|unsafe references/),
  });
  await expect(
    Effect.runPromise(community.importWorktree(folder, item.id, "animation")),
  ).rejects.toMatchObject({ reason: expect.stringContaining("invalid response") });
});

it("shares the verified preview and import flow and keeps moderation out of agent tools", async () => {
  const data = encodePng({ width: 1, height: 1, pixels: Uint8Array.of(12, 150, 30, 255) });
  const item: CommunityItem = {
    id: randomUUID(),
    name: "Green crystal",
    tags: "gem",
    kind: "icon",
    mime: "image/png",
    bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"),
    createdAt: new Date().toISOString(),
    status: "approved",
    favorite: true,
    reported: false,
    mine: true,
    uses: 1,
  };
  let approved = true;
  const { check, settings, generate, projectId, threadId, folder, community, store } =
    await fixture(async (input, init) => {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer session");
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === communityPath + "/browse") {
        if (typeof init?.body !== "string") throw new Error("Missing browse query");
        expect(JSON.parse(init.body)).toEqual({
          kind: "icon",
          query: "gem",
          collection: "community",
          sort: "popular",
          offset: 0,
        });
        return Response.json({
          items: [item, { ...item, id: randomUUID(), status: "pending" }],
          canReview: true,
          nextOffset: null,
        });
      }
      expect(url.pathname).toBe(communityPath + "/" + item.id);
      if (!approved) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(data), {
        headers: {
          "x-community-item": encodeURIComponent(JSON.stringify(item)),
          "content-length": String(item.bytes),
          "content-type": item.mime,
        },
      });
    });
  expect(await Effect.runPromise(community.preview(item.id))).toEqual({
    data: data.toString("base64"),
    mime: item.mime,
  });
  expect(await Effect.runPromise(store.list)).toEqual([]);
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, threadId, folder });
    const search = () => call(turn, "community_search", { kind: "icon", query: "gem" });
    const propose = () => call(turn, "community_import", { id: item.id });
    const stage = (extra = {}) =>
      call(turn, "asset_generate", { kind: "icon", prompt: "purple gem", ...extra });
    const denied = { result: { isError: true } };
    expect(await search()).toMatchObject(denied);
    settings.assetSourcing = "hybrid";
    expect(await stage()).toMatchObject(denied);
    expect(await propose()).toMatchObject(denied);
    expect(await call(turn, "community_preview", { id: item.id })).toMatchObject(denied);
    const page = await search();
    expect(page).toMatchObject({ result: { structuredContent: { items: [{ id: item.id }] } } });
    expect(JSON.stringify(page)).not.toContain("favorite");
    expect(await call(turn, "community_preview", { id: item.id })).toMatchObject({
      result: {
        content: [
          { type: "text" },
          { type: "image", mimeType: "image/png", data: expect.any(String) },
        ],
      },
    });
    expect(await Effect.runPromise(store.list)).toEqual([]);
    expect(await stage()).toMatchObject(denied);
    expect(
      await call(gateway.issue({ projectId, threadId, folder }), "community_import", {
        id: item.id,
      }),
    ).toMatchObject(denied);
    const proposals = await Promise.all([propose(), propose()]);
    expect(proposals).toContainEqual(
      expect.objectContaining({ result: expect.objectContaining({ isError: true }) }),
    );
    expect(proposals).toContainEqual(
      expect.objectContaining({
        result: expect.objectContaining({
          structuredContent: {
            asset: expect.objectContaining({
              status: "review",
              provenance: expect.objectContaining({ communityId: item.id, threadId }),
            }),
          },
        }),
      }),
    );
    await search();
    expect(await stage()).toMatchObject(denied);
    generate.mockRejectedValueOnce(new Error("Generator unavailable"));
    expect(await stage({ rejection: "Wrong color" })).toMatchObject(denied);
    const batch = ["Wrong color", "Wrong shape"].map((rejection) => stage({ rejection }));
    for (const result of await Promise.all(batch))
      expect(result).toMatchObject({ result: { isError: false } });
    settings.assetSourcing = "catalog";
    expect(await stage()).toMatchObject(denied);
    await search();
    approved = false;
    expect(await propose()).toMatchObject(denied);
    approved = true;
    expect(await propose()).toMatchObject({ result: { isError: false } });
    expect(generate).toHaveBeenCalledTimes(3);
  });
});

it("permits hybrid generation for the whole turn after a failed lookup and skips unsupported kinds", async () => {
  const { check, settings, projectId, threadId, folder, generate } = await fixture();
  settings.assetSourcing = "hybrid";
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, threadId, folder });
    expect(await call(turn, "community_search", { kind: "icon", query: "gem" })).toMatchObject({
      result: { isError: true },
    });
    expect(generate).not.toHaveBeenCalled();
    const stage = (kind: string) => call(turn, "asset_generate", { kind, prompt: "Blue gem" });
    expect(await stage("icon")).toMatchObject({ result: { isError: false } });
    expect(await stage("icon")).toMatchObject({ result: { isError: false } });
    expect(await stage("image")).toMatchObject({ result: { isError: true } });
    const next = gateway.issue({ projectId, threadId, folder });
    expect(await call(next, "asset_generate", { kind: "icon", prompt: "Blue gem" })).toMatchObject({
      result: { isError: true },
    });
    expect(await stage("thumbnail")).toMatchObject({ result: { isError: false } });
    settings.assetSourcing = "catalog";
    expect(await stage("thumbnail")).toMatchObject({ result: { isError: true } });
  });
});

async function call({ url, token }: { url: string; token: string }, name: string, args = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(text).not.toContain(preview);
  return JSON.parse(text) as unknown;
}

it("lists bounded revision metadata, including older uploads, within the grant's project", async () => {
  const { check, store, projectId, threadId, folder } = await fixture();
  const request = { kind: "image", generator: "openai", count: 1, prompt: "Brass rivets" } as const;
  const [sample] = await Effect.runPromise(store.generate(request, threadId));
  const [asset] = await Effect.runPromise(store.save([{ sampleId: sample!.id, name: assetName }]));
  const assetId = asset!.id;
  const previous = { assetId, version: 1 };
  await Effect.runPromise(store.accept(previous));
  await Effect.runPromise(
    store.upload({
      ...previous,
      name: assetName,
      projectId,
      kind: request.kind,
      sha256: sample!.sha256,
      creatorType: "user",
      creatorId: "1",
      apiKey: "fixture",
      contribute: false,
    }),
  );
  const [newer] = await Effect.runPromise(
    store.generate({ ...request, prompt: "Silver rivets", reference: sample!.id }),
  );
  await Effect.runPromise(store.save([{ sampleId: newer!.id, name: assetName, previous }]));
  const [icon] = await Effect.runPromise(store.generate({ ...request, kind: "icon" }));
  await Effect.runPromise(store.save([{ sampleId: icon!.id, name: assetName }]));

  await check(async (gateway) => {
    const reader = gateway.issue({ projectId, folder, threadId });
    const foreign = gateway.issue({ projectId: ProjectId.make(randomUUID()), folder, threadId });
    expect(await call(reader, "asset_list", { kind: "image", limit: 1 })).toMatchObject({
      result: {
        structuredContent: {
          revisions: [{ assetId, version: 2, provenance: { reference: sample!.id } }],
          nextOffset: 1,
        },
      },
    });
    expect(await call(reader, "asset_list", { kind: "image", limit: 1, offset: 1 })).toMatchObject({
      result: {
        structuredContent: { revisions: [{ assetId, version: 1, robloxId }], nextOffset: null },
      },
    });
    expect(
      await call(reader, "asset_list", { assetId, query: "BRASS", status: "uploaded" }),
    ).toMatchObject({
      result: {
        content: [{ type: "text" }],
        structuredContent: {
          revisions: [
            {
              assetId,
              status: "uploaded",
              robloxId,
              provenance: {
                generator: "openai",
                model,
                prompt: request.prompt,
                seed: sample!.seed,
                threadId,
              },
            },
          ],
          nextOffset: null,
        },
      },
    });
    expect(await call(foreign, "asset_list", { assetId })).toMatchObject({
      result: { structuredContent: { revisions: [], nextOffset: null } },
    });
    expect(await call(foreign, "asset_list", { projectId })).toMatchObject({
      error: { code: -32602 },
    });
    expect(await call(reader, "asset_list", { limit: 51 })).toMatchObject({
      error: { code: -32602 },
    });
  });
});

it("stages assets for the generating thread and rejects overrides", async () => {
  const { check, generate, upload, store, projectId, threadId, folder } = await fixture();
  await check(async (gateway) => {
    const writer = gateway.issue({ projectId, threadId, folder });
    const unscoped = gateway.issue({ threadId, folder });
    const image = { kind: "icon", prompt: "A blue hammer" };
    expect(await call(unscoped, "asset_generate", image)).toMatchObject({
      result: { isError: true },
    });
    const overrides = [
      { generator: "blender" },
      { generator: "local" },
      { count: 8 },
      { projectId: randomUUID() },
      { threadId: randomUUID() },
      { reference: randomUUID() },
      { kind: "model" },
      { model: { provider: "codex", model: "visible" } },
      { script: "import bpy" },
    ];
    const denied = await Promise.all([
      ...overrides.map((override) => call(writer, "asset_generate", { ...image, ...override })),
      call(writer, "asset_accept"),
      call(writer, "asset_upload"),
      call(writer, "asset_script"),
    ]);
    for (const result of denied) expect(result).toMatchObject({ error: { code: -32602 } });
    expect(generate).not.toHaveBeenCalled();
    expect(await Effect.runPromise(store.list)).toEqual([]);

    const stage = async (request: typeof image, generator: AssetRequest["generator"]) => {
      expect(await call(writer, "asset_generate", request)).toMatchObject({
        result: {
          isError: false,
          structuredContent: {
            asset: {
              kind: request.kind,
              version: 1,
              status: "review",
              provenance: { generator, threadId },
            },
          },
        },
      });
      expect(generate).toHaveBeenLastCalledWith(
        generator,
        { projectId, ...request, seed: expect.any(Number) },
        expect.any(AbortSignal),
      );
    };
    await stage(image, "openai");
    await stage({ kind: "sound", prompt: "Bell" }, "elevenlabs");
    await stage({ kind: "music", prompt: "Bright theme" }, "elevenlabs");
    expect(generate).toHaveBeenCalledTimes(3);
    expect(upload).not.toHaveBeenCalled();
    expect(await call(writer, "asset_list", { status: "review" })).toMatchObject({
      result: {
        structuredContent: {
          revisions: [
            { kind: "music", provenance: { threadId } },
            { kind: "sound", provenance: { threadId } },
            { kind: "icon", provenance: { threadId } },
          ],
        },
      },
    });
  });
});

it("generates images on the ChatGPT plan first, then a saved key, and names the alternatives", async () => {
  const { check, catalog, generate, keyedImageGenerators, store, projectId, threadId, folder } =
    await fixture();
  const access = { enabled: true, custom: [], hidden: [] };
  const setCodex = (enabled: boolean) =>
    Effect.runPromise(
      catalog.setAgentModels({
        providers: { codex: { ...access, enabled }, claude: access },
      }),
    );
  const used = () => generate.mock.lastCall?.[0];
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, threadId, folder });
    const stage = (extra = {}) =>
      call(turn, "asset_generate", { kind: "icon", prompt: "Viking dragon", ...extra });
    const denied = (message: string) => ({
      result: {
        isError: true,
        structuredContent: { message: expect.stringContaining(message) },
      },
    });
    await setCodex(true);
    await stage();
    expect(used()).toBe("chatgpt");
    generate.mockRejectedValueOnce(problem("Your ChatGPT image limit has been reached."));
    expect(await stage()).toMatchObject(
      denied("limit has been reached. Other connected generators: openai, google."),
    );
    expect(generate).toHaveBeenCalledTimes(2);
    await stage({ generator: "google" });
    expect(used()).toBe("google");
    const [icon] = await Effect.runPromise(store.list);
    await stage({ revises: icon!.id });
    expect(used()).toBe("google");
    expect(await stage({ kind: "sound", generator: "google" })).toMatchObject(
      denied("Only thumbnails, icons and images"),
    );

    keyedImageGenerators.mockRejectedValue(problem("Could not read the saved API key."));
    await stage();
    expect(used()).toBe("chatgpt");
    await setCodex(false);
    expect(await stage()).toMatchObject(denied("Could not read the saved API key."));
    keyedImageGenerators.mockResolvedValue(["google"]);
    await stage();
    expect(used()).toBe("google");
    expect(await stage({ generator: "chatgpt" })).toMatchObject(denied("Connected: google."));
    const calls = generate.mock.calls.length;
    keyedImageGenerators.mockResolvedValue([]);
    expect(await stage()).toMatchObject(denied("No image generator is connected."));
    expect(generate).toHaveBeenCalledTimes(calls);
  });
});

it("adds a version to the asset an agent revises, without another community search", async () => {
  const { check, store, projectId, threadId, folder, settings, generate } = await fixture();
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, folder, threadId });
    await call(turn, "asset_generate", { kind: "icon", prompt: "Round table" });
    const [first] = await Effect.runPromise(store.list);
    settings.assetSourcing = "hybrid";
    const revise = (kind: string) =>
      call(turn, "asset_generate", {
        kind,
        prompt: "Square table",
        revises: first!.id,
      });
    expect(await revise("image")).toMatchObject({ result: { isError: true } });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await revise("icon")).toMatchObject({
      result: {
        structuredContent: { asset: { assetId: first!.id, version: 2, status: "review" } },
      },
    });
  });
  const assets = await Effect.runPromise(store.list);
  expect(assets).toHaveLength(1);
  expect(assets[0]!.revisions.map(({ prompt }) => prompt)).toEqual(["Square table", "Round table"]);
});

it("preserves asset library GLB imports and inspection for community models", async () => {
  const data = glb({ scene: 0, scenes: [{}] });
  const { item, ready } = communityFixture("model", "Table", "model/gltf-binary", data);
  const { check, store, projectId, threadId, folder, settings, inspect } = await ready;
  settings.assetSourcing = "hybrid";
  await check(async (gateway) => {
    const turn = gateway.issue({ projectId, folder, threadId });
    await call(turn, "community_search", { kind: item.kind, query: "table" });
    expect(await call(turn, "community_import", { id: item.id })).toMatchObject({
      result: {
        structuredContent: {
          asset: { kind: "model", status: "review", provenance: { communityId: item.id } },
        },
      },
    });
    const [asset] = await Effect.runPromise(store.list);
    const assetId = asset!.id;
    expect(await call(turn, "asset_inspect", { assetId })).toMatchObject({
      result: {
        structuredContent: {
          assetId,
          version: 1,
          views: ["front", "side", "back", "top"],
          ...facts,
        },
        content: expect.arrayContaining([
          { type: "image", data: "c2hlZXQ=", mimeType: "image/png" },
        ]),
      },
    });
    expect(inspect).toHaveBeenCalledExactlyOnceWith(
      {
        mime: item.mime,
        data: data.toString("base64"),
      },
      expect.any(AbortSignal),
    );
    const wrong = [{ assetId, version: 4 }, { assetId: randomUUID() }];
    for (const result of await Promise.all(wrong.map((args) => call(turn, "asset_inspect", args))))
      expect(result).toMatchObject({ result: { isError: true } });
    expect(inspect).toHaveBeenCalledTimes(1);
  });
});
