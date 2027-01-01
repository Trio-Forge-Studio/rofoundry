import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vitest";
import * as Database from "../persistence/Database.ts";
import { host } from "../wsl/Channel.ts";
import { make } from "./Resources.ts";

vi.mock(import("../wsl/Channel.ts"), async (original) => ({
  ...(await original()),
  inLinuxEngine: true,
  host: vi.fn(),
}));

it.effect("starts without Windows, but reports and forgets a preset that Windows refuses", () =>
  Effect.gen(function* () {
    const home = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "resources-wsl-"))),
      (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
    );
    vi.mocked(host).mockRejectedValue(new Error("Windows disconnected."));
    const resources = yield* make(home, () => new Map());
    const error = yield* Effect.flip(resources.setPreset("economy"));
    assert.strictEqual(error.reason, "Could not apply the preset on Windows.");
    assert.strictEqual(yield* resources.preset, "automatic");
    assert.deepStrictEqual(yield* Effect.promise(() => readdir(home)), []);
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Database.layer({
        filename: ":memory:",
        migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
      }),
    ),
  ),
);
