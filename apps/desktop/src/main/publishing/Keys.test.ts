import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AssetUploadInput,
  ProjectId,
  type PublishInput,
  ThreadId,
} from "@rofoundry/contracts/ipc";
import { app, safeStorage } from "electron";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { KeyError, readCreator, readKey, writeCreator, writeKey } from "./Keys.ts";
import { forgetProject, resolveKey, settings } from "../app/GenerationKeys.ts";
import {
  confirmation,
  confirmUpload,
  holdOpen,
  publishWithProjectKey,
  uploadAssetWithProjectKey,
} from "./Approval.ts";

vi.mock("electron", async () => ({
  app: new (await import("node:events")).EventEmitter(),
  safeStorage: {
    isAsyncEncryptionAvailable: vi.fn(async () => true),
    encryptStringAsync: vi.fn(async (value: string) =>
      Buffer.from(Buffer.from(value).toString("base64")),
    ),
    decryptStringAsync: vi.fn(async (bytes: Buffer) => ({
      result: Buffer.from(bytes.toString(), "base64").toString(),
    })),
  },
}));

function fixture() {
  const dataDirectory = mkdtempSync(join(tmpdir(), "keys-"));
  onTestFinished(() => rmSync(dataDirectory, { recursive: true, force: true }));
  return { dataDirectory, projectId: "../project", apiKey: "synthetic-test-value" };
}

it("inherits per-provider defaults, isolates overrides and returns only status to settings", async () => {
  const { dataDirectory: home } = fixture();
  const a = ProjectId.make(randomUUID());
  const b = ProjectId.make(randomUUID());
  const run = Effect.runPromise;
  const set = (projectId: ProjectId | null, apiKey: string | null) =>
    run(settings(home, { projectId, change: { provider: "openai", apiKey } }));
  const read = (id: ProjectId) => run(resolveKey(home, id, "openai"));
  expect(await read(a)).toBeNull();
  expect(await set(null, "default-secret")).toEqual({
    ok: true,
    sources: { openai: "default", google: "missing", elevenlabs: "missing" },
  });
  expect(await read(a)).toBe("default-secret");
  expect(await set(a, "override-secret")).toEqual({
    ok: true,
    sources: { openai: "override", google: "missing", elevenlabs: "missing" },
  });
  await set(null, "new-default");
  expect(await read(a)).toBe("override-secret");
  expect(await read(b)).toBe("new-default");
  expect(await run(resolveKey(home, a, "elevenlabs"))).toBeNull();
  await set(a, "new-override");
  expect(await read(a)).toBe("new-override");
  const dir = join(home, "generation-keys");
  const files = readdirSync(dir);
  expect(files).toHaveLength(2);
  for (const file of files) expect(readFileSync(join(dir, file)).includes("new-")).toBe(false);
  expect(await set(a, null)).toMatchObject({ sources: { openai: "default" } });
  expect(await read(a)).toBe("new-default");
  await set(a, "retained");
  await set(null, null);
  expect(await read(a)).toBe("retained");
  expect(await read(b)).toBeNull();
});

it("keeps the previous key after a failed rotation and never bills a default for a corrupt override", async () => {
  const { dataDirectory: home } = fixture();
  const projectId = ProjectId.make(randomUUID());
  const change = { provider: "elevenlabs", apiKey: "project-secret" } as const;
  const run = Effect.runPromise;
  await run(settings(home, { projectId, change }));
  const dir = join(home, "generation-keys");
  const [file] = readdirSync(dir);
  await run(settings(home, { projectId: null, change: { ...change, apiKey: "default-secret" } }));
  vi.spyOn(safeStorage, "encryptStringAsync").mockRejectedValueOnce(
    new Error("private diagnostic"),
  );
  expect(
    await run(settings(home, { projectId, change: { ...change, apiKey: "replacement" } })),
  ).toEqual({ ok: false });
  expect(await run(resolveKey(home, projectId, "elevenlabs"))).toBe(change.apiKey);
  writeFileSync(join(dir, file!), "invalid");
  expect(await run(Effect.flip(resolveKey(home, projectId, "elevenlabs")))).toBeInstanceOf(
    KeyError,
  );
  expect(await run(settings(home, { projectId }))).toMatchObject({
    sources: { elevenlabs: "override" },
  });
  await run(settings(home, { projectId, change: { ...change, apiKey: null } }));
  expect(await run(resolveKey(home, projectId, "elevenlabs"))).toBe("default-secret");
});

it("stores only the encrypted value and binds it to its project", async () => {
  const input = fixture();
  const directory = join(input.dataDirectory, "publishing");
  await Effect.runPromise(writeKey(input));
  const [name] = readdirSync(directory);
  const bytes = readFileSync(join(directory, name!));
  expect(bytes.includes(input.apiKey)).toBe(false);
  expect(await Effect.runPromise(readKey(input))).toBe(input.apiKey);
  await Effect.runPromise(writeKey({ ...input, apiKey: "replacement" }));
  expect(await Effect.runPromise(readKey(input))).toBe("replacement");
  const other = { ...input, projectId: "another" };
  await Effect.runPromise(writeKey(other));
  const second = readdirSync(directory).find((file) => file !== name);
  writeFileSync(join(directory, second!), bytes);
  expect(await Effect.runPromise(Effect.flip(readKey(other)))).toBeInstanceOf(KeyError);
});

it("fails closed without encryption and hides native errors", async () => {
  const input = fixture();
  vi.spyOn(safeStorage, "isAsyncEncryptionAvailable").mockResolvedValueOnce(false);
  expect(await Effect.runPromise(Effect.flip(writeKey(input)))).toBeInstanceOf(KeyError);
  vi.spyOn(safeStorage, "encryptStringAsync").mockRejectedValueOnce(new Error(input.apiKey));
  const error = await Effect.runPromise(Effect.flip(writeKey(input)));
  expect(JSON.stringify(error)).not.toContain(input.apiKey);
  expect(readdirSync(input.dataDirectory)).toEqual([]);
});

it("confirms each destination separately and rotates one shared key only after success", async () => {
  const { dataDirectory, projectId, apiKey } = fixture();
  const staging: PublishInput = {
    projectId: ProjectId.make(projectId),
    threadId: ThreadId.make(randomUUID()),
    requestId: randomUUID(),
    target: "staging",
    universeId: "123",
    placeId: "456",
    commit: "a".repeat(40),
    apiKey,
  };
  const live: PublishInput = {
    ...staging,
    target: "live",
    placeId: "789",
    requestId: randomUUID(),
    apiKey: "",
  };
  for (const input of [staging, live]) {
    const prompt = confirmation(input);
    expect(prompt.message).toContain(input.target + " place");
    expect(prompt.detail).toContain(input.universeId);
    expect(prompt.detail).toContain(input.placeId);
    expect(prompt.detail).toContain(input.commit);
    expect(JSON.stringify(prompt)).not.toContain(apiKey);
    expect(prompt.buttons).toEqual(["Cancel", "Accept"]);
    expect(prompt.defaultId).toBe(0);
    expect(prompt.cancelId).toBe(0);
  }
  const upload = vi.fn((input: PublishInput) =>
    Effect.succeed(
      input.apiKey === "rejected"
        ? { ok: false as const, message: "Invalid key" }
        : { ok: true as const, version: 7 },
    ),
  );
  const warn = vi.fn();
  const accept = (input: PublishInput) =>
    Effect.runPromise(publishWithProjectKey(dataDirectory, input, upload, Effect.sync(warn)));
  expect((await accept({ ...staging, apiKey: "" })).ok).toBe(false);
  expect(upload).not.toHaveBeenCalled();
  expect((await accept(staging)).ok).toBe(true);
  expect((await accept({ ...live, apiKey: "rejected" })).ok).toBe(false);
  expect((await accept(live)).ok).toBe(true);
  expect(upload).toHaveBeenLastCalledWith({ ...live, apiKey });
  expect((await accept({ ...live, apiKey: "rotated" })).ok).toBe(true);
  expect((await accept({ ...staging, apiKey: "" })).ok).toBe(true);
  expect(upload).toHaveBeenLastCalledWith({ ...staging, apiKey: "rotated" });
  expect(readdirSync(join(dataDirectory, "publishing"))).toHaveLength(1);
  const creator = { type: "group", id: "12345" } as const;
  const assets = { creator, contribute: false, again: false };
  expect(confirmation({ ...staging, assets }).detail).toContain("group 12345");
  const remembered = () => Effect.runPromise(readCreator({ dataDirectory, projectId }));
  await accept({ ...staging, assets, apiKey: "rejected" });
  expect(await remembered()).toBeNull();
  await accept({ ...staging, assets, apiKey: "" });
  expect(await remembered()).toEqual(creator);
  expect(warn).not.toHaveBeenCalled();
  vi.spyOn(safeStorage, "encryptStringAsync").mockRejectedValueOnce(new Error("locked"));
  expect((await accept(staging)).ok).toBe(true);
  expect(warn).toHaveBeenCalledOnce();
  expect(await Effect.runPromise(readKey({ dataDirectory, projectId }))).toBe("rotated");
});

it("uploads an accepted asset without another dialog and remembers its creator once it succeeds", async () => {
  const { dataDirectory, projectId, apiKey } = fixture();
  const project = { dataDirectory, projectId };
  const input: AssetUploadInput = {
    projectId: ProjectId.make(projectId),
    assetId: randomUUID(),
    name: "Gate sign",
    kind: "image",
    version: 3,
    sha256: "f".repeat(64),
    creatorType: "group",
    creatorId: "12345",
    apiKey,
    contribute: false,
  };
  const emitter = new EventEmitter();
  const upload = vi.fn((request: AssetUploadInput) =>
    Effect.sync(() => {
      expect(emitter.listenerCount("close")).toBe(1);
      expect(app.listenerCount("before-quit")).toBe(1);
      return request.apiKey === "rejected"
        ? { ok: false as const, message: "Invalid key" }
        : { ok: true as const, robloxId: "455" };
    }),
  );
  const accept = (request: AssetUploadInput) =>
    Effect.runPromise(
      holdOpen(emitter, uploadAssetWithProjectKey(dataDirectory, request, upload, Effect.void)),
    );
  const creator = () => Effect.runPromise(readCreator(project));
  expect(await creator()).toBeNull();
  expect((await accept({ ...input, apiKey: "" })).ok).toBe(false);
  expect(upload).not.toHaveBeenCalled();
  expect((await accept({ ...input, apiKey: "rejected" })).ok).toBe(false);
  expect(await creator()).toBeNull();
  expect(await accept(input)).toEqual({ ok: true, robloxId: "455" });
  expect(await creator()).toEqual({ type: "group", id: "12345" });
  expect(await accept({ ...input, creatorType: "user", creatorId: "7", apiKey: "" })).toEqual({
    ok: true,
    robloxId: "455",
  });
  expect(upload).toHaveBeenLastCalledWith({ ...input, creatorType: "user", creatorId: "7" });
  expect(await creator()).toEqual({ type: "user", id: "7" });
  expect(emitter.listenerCount("close")).toBe(0);
  expect(app.listenerCount("before-quit")).toBe(0);
});

it("publishes only after native Accept", async () => {
  const emitter = new EventEmitter();
  const upload = Effect.sync(() => ({ ok: true as const, version: 7 }));
  const publish = (response: number) =>
    Effect.runPromise(
      confirmUpload(emitter, async () => ({ response }), "Publication cancelled.", upload),
    );
  expect(await publish(0)).toEqual({ ok: false, message: "Publication cancelled." });
  expect(await publish(1)).toEqual({ ok: true, version: 7 });
});

it("deletes every key of a deleted project and keeps the defaults and the other projects", async () => {
  const { dataDirectory: home, apiKey } = fixture();
  const deleted = ProjectId.make(randomUUID());
  const kept = ProjectId.make(randomUUID());
  const run = Effect.runPromise;
  const stored = () =>
    readdirSync(home, { recursive: true, withFileTypes: true }).filter((file) => file.isFile());
  await run(settings(home, { projectId: null, change: { provider: "openai", apiKey: "default" } }));
  const fill = async (projectId: ProjectId) => {
    await run(settings(home, { projectId, change: { provider: "openai", apiKey } }));
    await run(settings(home, { projectId, change: { provider: "elevenlabs", apiKey } }));
    await run(writeKey({ dataDirectory: home, projectId, apiKey }));
    await run(writeCreator({ type: "user", id: "1" }, { dataDirectory: home, projectId }));
  };
  await fill(kept);
  const before = stored().map(({ name }) => name);
  await fill(deleted);
  expect(stored()).toHaveLength(9);

  await run(forgetProject(home, deleted));
  expect(stored().map(({ name }) => name)).toEqual(before);
  expect(await run(resolveKey(home, deleted, "openai"))).toBe("default");
  expect(await run(resolveKey(home, kept, "openai"))).toBe(apiKey);
  // A project without keys, or a second deletion.
  await run(forgetProject(home, deleted));
});
