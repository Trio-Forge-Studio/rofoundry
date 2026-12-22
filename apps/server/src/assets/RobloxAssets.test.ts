import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectId } from "@rofoundry/contracts/ipc";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { problem } from "../threads/Conversation.ts";
import { uploadRobloxAsset } from "./RobloxAssets.ts";
import { uploadReceipt } from "./UploadReceipt.ts";

const api = "https://apis.roblox.com/assets/v1";
const key = "mock-private-key";
const input = {
  name: 'Ruins "Entrance"',
  mime: "image/png" as const,
  bytes: Buffer.from([0, 1, 2, 3, 4]).subarray(1, 4),
  creatorType: "user" as const,
  creatorId: "9223372036854775807",
  apiKey: key,
};
const operation = { path: "operations/create-asset_01" };
const completed = {
  ...operation,
  done: true,
  response: { path: "assets/9007199254740993", assetId: "9007199254740993" },
};
const mockFetch = () => vi.spyOn(globalThis, "fetch").mockRejectedValue(problem(key));
type Input = Parameters<typeof uploadRobloxAsset>[0];
const projectId = ProjectId.make("5b0a4f0e-6a2e-4c55-9d0b-0d0a6f6f2f10");

/** Uploads one version as a hub that has just started, so only the disk carries anything over. */
async function hub() {
  const home = await mkdtemp(join(tmpdir(), "rofoundry-receipt-"));
  onTestFinished(() => rm(home, { recursive: true, force: true, maxRetries: 3 }));
  const upload = async (change: Partial<Input> = {}, interrupt?: AbortSignal) => {
    const sent = { ...input, ...change };
    const creator = { type: sent.creatorType, id: sent.creatorId };
    return uploadRobloxAsset(sent, uploadReceipt(home, projectId, "version", creator), interrupt);
  };
  return { home, folder: join(home, "projects", projectId, "uploads"), upload };
}
const uploadOnce = async (...request: Parameters<Awaited<ReturnType<typeof hub>>["upload"]>) =>
  (await hub()).upload(...request);

afterEach(() => vi.restoreAllMocks());

it.each([
  ["image/png", "Image", "asset.png", "user", "userId"],
  ["audio/mpeg", "Audio", "asset.mp3", "group", "groupId"],
  ["model/fbx", "Model", "asset.fbx", "user", "userId"],
  ["model/x-rbxm", "Animation", "animation.rbxmx", "group", "groupId"],
] as const)(
  "creates a %s asset and returns the completed operation's ID",
  async (mime, assetType, filename, creatorType, creatorField) => {
    const fetch = mockFetch()
      .mockResolvedValueOnce(Response.json(operation))
      .mockResolvedValueOnce(Response.json(completed));

    await expect(uploadOnce({ mime, creatorType })).resolves.toBe("9007199254740993");
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, options] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`${api}/assets`);
    expect(options).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: { "x-api-key": key },
    });
    const form = options?.body;
    expect.assert(form instanceof FormData);
    const metadata = form.get("request");
    expect.assert(typeof metadata === "string");
    expect(JSON.parse(metadata)).toEqual({
      assetType,
      displayName: input.name,
      description: input.name,
      creationContext: { creator: { [creatorField]: input.creatorId }, expectedPrice: 0 },
    });
    const file = form.get("fileContent");
    expect.assert(file instanceof File);
    expect(file.name).toBe(filename);
    expect(file.type).toBe(mime);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(input.bytes);
    expect(fetch.mock.calls[1]).toEqual([
      `${api}/${operation.path}`,
      { redirect: "error", headers: { "x-api-key": key }, signal: options?.signal },
    ]);
  },
);

it("keeps polling a pending operation without sending the asset again", async () => {
  const fetch = mockFetch()
    .mockResolvedValueOnce(Response.json(operation))
    .mockResolvedValueOnce(Response.json({ ...operation, done: false }))
    .mockResolvedValueOnce(Response.json({ ...completed, response: { assetId: 123 } }));

  await expect(uploadOnce()).resolves.toBe("123");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    `${api}/assets`,
    `${api}/${operation.path}`,
    `${api}/${operation.path}`,
  ]);
});

it.each(["0", "0123", "12.3", "-12", "123\n", "9223372036854775808"])(
  "rejects an invalid creator ID before contacting Roblox (%j)",
  async (creatorId) => {
    const fetch = mockFetch();
    await expect(uploadOnce({ creatorId })).rejects.toMatchObject({
      _tag: "ThreadError",
      reason: "Enter a valid Roblox user or group ID.",
    });
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each([
  { mime: "audio/wav" },
  { mime: "model/gltf-binary" },
  { bytes: Buffer.alloc(20_000_001) },
  { bytes: Buffer.alloc(0) },
  { apiKey: `${key}\r\n` },
] satisfies Partial<Parameters<typeof uploadRobloxAsset>[0]>[])(
  "rejects unsupported upload inputs before sending a request",
  async (change) => {
    const fetch = mockFetch();
    await expect(uploadOnce(change)).rejects.toMatchObject({
      _tag: "ThreadError",
      reason: expect.not.stringContaining(key),
    });
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each([`https://elsewhere.invalid/${key}`, "operations/%2e%2e", "operations/id?next=1"])(
  "does not follow a malformed operation path",
  async (path) => {
    const fetch = mockFetch().mockResolvedValueOnce(Response.json({ path }));
    await expect(uploadOnce()).rejects.toMatchObject({
      _tag: "ThreadError",
      reason: expect.stringContaining("Check Creator Dashboard before uploading again."),
    });
    expect(fetch).toHaveBeenCalledOnce();
  },
);

it.each([
  { ...completed, path: "operations/other-asset" },
  { ...completed, response: { assetId: 9007199254740992 } },
  { ...completed, response: { assetId: "12", path: "assets/99" } },
])("requires the result of the same operation and a valid asset ID", async (state) => {
  mockFetch()
    .mockResolvedValueOnce(Response.json(operation))
    .mockResolvedValueOnce(Response.json(state));
  await expect(uploadOnce()).rejects.toMatchObject({
    _tag: "ThreadError",
    reason: expect.stringContaining("Could not confirm"),
  });
});

it("sanitizes a failed operation, a denied request, and transport errors", async () => {
  const fetch = mockFetch()
    .mockResolvedValueOnce(Response.json(operation))
    .mockResolvedValueOnce(
      Response.json({ ...operation, done: true, error: { code: 3, message: key } }),
    )
    .mockResolvedValueOnce(new Response(key, { status: 403 }));
  await expect(uploadOnce()).rejects.toMatchObject({
    reason: "Roblox rejected the asset upload (code 3).",
  });
  await expect(uploadOnce()).rejects.toMatchObject({
    reason: expect.stringContaining("Assets Read and Write permissions"),
  });
  await expect(uploadOnce()).rejects.toMatchObject({
    operation: "uncertainUpload",
    reason:
      "Could not confirm the Roblox asset upload. Check Creator Dashboard before uploading again.",
  });
  expect(fetch).toHaveBeenCalledTimes(4);
});

it.each(["canceled", "timed out"])("stops waiting when the upload is %s", async (outcome) => {
  const controller = new AbortController();
  if (outcome === "timed out") vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  const fetch = mockFetch()
    .mockResolvedValueOnce(Response.json(operation))
    .mockImplementationOnce(async (_url, init) => {
      controller.abort(problem(key));
      const { signal } = init ?? {};
      expect(signal?.aborted).toBe(true);
      signal?.throwIfAborted();
      throw new Error("Expected the poll to abort");
    });
  const interrupt = outcome === "canceled" ? controller.signal : undefined;
  await expect(uploadOnce({}, interrupt)).rejects.toMatchObject({
    _tag: "ThreadError",
    reason: "Roblox has not confirmed this asset upload yet. Try again to check it.",
  });
  expect(fetch).toHaveBeenCalledTimes(2);
});

const posts = (fetch: ReturnType<typeof mockFetch>) =>
  fetch.mock.calls.filter(([, init]) => init?.method === "POST").length;
const offline = (code: string) =>
  new TypeError("fetch failed", { cause: Object.assign(new Error(key), { code }) });

it.each([
  ["a lost connection", () => Promise.reject(offline("UND_ERR_SOCKET"))],
  ["an outage", async () => new Response(key, { status: 503 })],
  ["a key that cannot read", async () => new Response(key, { status: 403 })],
])("gets the ID of a sent file after %s, without sending it again", async (_name, poll) => {
  const { upload } = await hub();
  const fetch = mockFetch()
    .mockResolvedValueOnce(Response.json(operation))
    .mockImplementationOnce(poll);
  const failure: unknown = await upload().catch((error: unknown) => error);
  expect(failure).toMatchObject({ reason: expect.not.stringContaining(key) });
  expect(failure).not.toHaveProperty("operation");
  fetch.mockResolvedValueOnce(Response.json(completed));
  await expect(upload()).resolves.toBe("9007199254740993");
  await expect(upload()).resolves.toBe("9007199254740993");
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(posts(fetch)).toBe(1);
});

it.each([
  ["the answer is lost", () => Promise.reject(offline("UND_ERR_SOCKET"))],
  ["Roblox fails", async () => new Response(key, { status: 500 })],
])("waits for the creator before sending a file again when %s", async (_name, answer) => {
  const { upload } = await hub();
  const fetch = mockFetch().mockImplementationOnce(answer);
  await expect(upload()).rejects.toMatchObject({ operation: "uncertainUpload" });
  await expect(upload()).rejects.toMatchObject({ operation: "uncertainUpload" });
  expect(fetch).toHaveBeenCalledOnce();

  fetch.mockResolvedValueOnce(Response.json(completed));
  await expect(upload({ creatorId: "42" })).resolves.toBe("9007199254740993");
  await expect(upload()).rejects.toMatchObject({ operation: "uncertainUpload" });

  fetch.mockResolvedValueOnce(Response.json({ ...completed, response: { assetId: 7 } }));
  await expect(upload({ again: true })).resolves.toBe("7");
  await expect(upload({ again: true })).resolves.toBe("7");
  expect(posts(fetch)).toBe(3);
});

it("asks the creator once Roblox no longer knows the operation", async () => {
  const { upload } = await hub();
  mockFetch()
    .mockResolvedValueOnce(Response.json(operation))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(upload()).rejects.toMatchObject({ operation: "uncertainUpload" });
});

it.each([
  ["Roblox is unreachable", () => Promise.reject(offline("ECONNREFUSED"))],
  ["Roblox denies it", async () => new Response(key, { status: 403 })],
  ["Roblox refuses it", async () => new Response(key, { status: 400 })],
  [
    "the operation fails",
    async () => Response.json({ ...operation, done: true, error: { code: 3 } }),
  ],
])("sends the file on the next try when %s", async (_name, answer) => {
  const { upload } = await hub();
  const fetch = mockFetch().mockImplementationOnce(answer);
  await expect(upload()).rejects.not.toHaveProperty("operation");
  fetch.mockResolvedValueOnce(Response.json(completed));
  await expect(upload()).resolves.toBe("9007199254740993");
  expect(posts(fetch)).toBe(2);
});

it("sends nothing when it cannot keep a receipt, and trusts no damaged one", async () => {
  const { home, folder, upload } = await hub();
  const fetch = mockFetch();
  await writeFile(join(home, "projects"), "");
  await expect(upload()).rejects.toMatchObject({ _tag: "ThreadError" });
  expect(fetch).not.toHaveBeenCalled();

  await rm(join(home, "projects"));
  await expect(upload()).rejects.toMatchObject({ operation: "uncertainUpload" });
  const [receipt] = await readdir(folder);
  await writeFile(join(folder, receipt!), "{");
  await expect(upload()).rejects.toMatchObject({ operation: "uncertainUpload" });
  expect(fetch).toHaveBeenCalledOnce();
});
