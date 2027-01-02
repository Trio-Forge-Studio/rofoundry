import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GameConnection, ProjectId } from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { handle } from "./GameConnections.ts";
import { readKey } from "./Keys.ts";

vi.mock("electron", () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (value: string) => Buffer.from(Buffer.from(value).toString("base64")),
    decryptStringAsync: async (bytes: Buffer) => ({
      result: Buffer.from(bytes.toString(), "base64").toString(),
    }),
  },
}));

const scopes = (universeIds: string[]) => [
  { name: "universe", operations: ["publish", "read", "write"], universeIds },
  { name: "universe.place.luau-execution-session", operations: ["read", "write"], universeIds },
  { name: "asset", operations: ["read", "write"] },
];
const report = (universeIds: string[]) => ({
  enabled: true,
  expired: false,
  scopes: scopes(universeIds),
});

function fixture() {
  const home = mkdtempSync(join(tmpdir(), "game-"));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  onTestFinished(() => void vi.unstubAllGlobals());
  const projectId = ProjectId.make(randomUUID());
  const keys = new Map<string, unknown>([["one-game", report(["10"])]]);
  let status = 200;
  vi.stubGlobal("fetch", async (url: string, init: { body?: string }) => {
    if (status !== 200) return Response.json({}, { status });
    if (url.endsWith("/api-keys/v1/introspect")) {
      const known = Array.from(keys).find(
        ([apiKey]) => init.body === JSON.stringify({ apiKey }),
      )?.[1];
      return Response.json(known ?? {}, { status: known ? 200 : 404 });
    }
    expect(url).toBe("https://apis.roblox.com/cloud/v2/universes/10");
    return Response.json({
      displayName: "Obby",
      rootPlace: "universes/10/places/20",
      visibility: "PRIVATE",
      voiceChatEnabled: true,
    });
  });
  const run = (action: GameConnection["action"]) =>
    Effect.runPromise(handle(home, { projectId, action }));
  return {
    keys,
    run,
    connect: (apiKey: string, taken: string[] = []) => run({ type: "connect", apiKey, taken }),
    saved: () =>
      Effect.runPromise(
        readKey({ dataDirectory: home, projectId }).pipe(Effect.orElseSucceed(() => null)),
      ),
    answer: (next: number) => {
      status = next;
    },
  };
}

it("finds the game from a key that covers only that game, then reads and forgets it", async () => {
  const { run, connect, saved } = fixture();
  const connected = {
    ok: true,
    game: { universeId: "10", placeId: "20", name: "Obby" },
    isPublic: false,
    voice: true,
  };
  expect(await connect("one-game")).toEqual(connected);
  expect(await saved()).toBe("one-game");
  expect(await run({ type: "read", universeId: "10" })).toEqual(connected);
  expect(await run({ type: "forget" })).toBeNull();
  expect(await run({ type: "read", universeId: "10" })).toEqual({
    ok: false,
    reason: "missingKey",
  });
});

it("refuses a key that reaches another game, lacks a permission or is off, and keeps the old key", async () => {
  const { keys, connect, saved } = fixture();
  await connect("one-game");
  keys.set("every", report(["*"]));
  keys.set("two", report(["10", "11"]));
  // One unused permission is enough to reach every game.
  keys.set("wide", {
    ...report(["10"]),
    scopes: [...scopes(["10"]), { name: "extra", operations: ["write"], universeIds: ["*"] }],
  });
  for (const key of ["every", "two", "wide"])
    // eslint-disable-next-line no-await-in-loop -- Each key replaces the one before it.
    expect(await connect(key)).toEqual({
      ok: false,
      reason: "scopes",
      missing: [],
      tooWide: true,
    });
  keys.set("no-assets", { ...report(["10"]), scopes: scopes(["10"]).slice(0, 2) });
  expect(await connect("no-assets")).toEqual({
    ok: false,
    reason: "scopes",
    missing: ["asset:read", "asset:write"],
    tooWide: false,
  });
  keys.set("expired", { ...report(["10"]), expired: true });
  expect(await connect("expired")).toEqual({ ok: false, reason: "inactive" });
  expect(await connect("unknown")).toEqual({ ok: false, reason: "invalid" });
  expect(await connect("one-game", ["10"])).toEqual({
    ok: false,
    reason: "taken",
    universeId: "10",
  });
  expect(await saved()).toBe("one-game");
});

it("does not blame the key when Roblox is down", async () => {
  const { run, connect, answer } = fixture();
  await connect("one-game");
  for (const [status, reason] of [
    [503, "offline"],
    [429, "offline"],
    [401, "invalid"],
  ] as const) {
    answer(status);
    // eslint-disable-next-line no-await-in-loop -- The fake Roblox answers one status at a time.
    expect(await run({ type: "read", universeId: "10" })).toEqual({ ok: false, reason });
  }
});
