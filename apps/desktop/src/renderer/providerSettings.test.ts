import { type AgentModelSettings } from "@rofoundry/contracts";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";
import { expect, it, vi } from "vitest";
import { defaults } from "./modelPreferences.ts";

class Offline extends Data.TaggedError("Offline") {}

it("syncs hybrid for older settings and persists sourcing changes across reloads", async () => {
  const codex = { ...defaults, enabled: false };
  const storage = new Map([["provider-settings-v1", JSON.stringify({ codex, claude: defaults })]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  try {
    vi.resetModules();
    const settings = await import("./providerSettings.ts");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* Queue.unbounded<AgentModelSettings>();
          yield* settings.syncAgentModels((input) =>
            Queue.offer(updates, input).pipe(Effect.asVoid),
          );
          const initial = yield* Queue.take(updates);
          expect(initial.assetSourcing).toBe("hybrid");
          expect(initial.providers.codex.enabled).toBe(false);
          for (const mode of ["catalog", "generate"] as const) {
            settings.setAssetSourcing(mode);
            expect((yield* Queue.take(updates)).assetSourcing).toBe(mode);
          }
        }),
      ),
    );
    vi.resetModules();
    const reloaded = await import("./providerSettings.ts");
    expect(reloaded.providerSettings()).toMatchObject({ codex, assetSourcing: "generate" });
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

it("sends a change again after a failure, and still sends the later ones", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
  try {
    vi.resetModules();
    const settings = await import("./providerSettings.ts");
    await Effect.runPromise(
      Effect.gen(function* () {
        const calls = yield* Queue.unbounded<AgentModelSettings>();
        let fails = false;
        yield* settings.syncAgentModels((input) =>
          Effect.andThen(
            Queue.offer(calls, input),
            Effect.suspend(() => (fails ? Effect.fail(new Offline()) : Effect.void)),
          ),
        );
        yield* Queue.take(calls);
        fails = true;
        settings.setAssetSourcing("catalog");
        yield* Queue.take(calls);
        for (let attempt = 0; attempt < 5; attempt++) {
          yield* TestClock.adjust("1 minute");
          expect((yield* Queue.take(calls)).assetSourcing).toBe("catalog");
        }
        yield* TestClock.adjust("1 hour");
        expect(yield* Queue.size(calls)).toBe(0);
        fails = false;
        settings.setAssetSourcing("generate");
        expect((yield* Queue.take(calls)).assetSourcing).toBe("generate");
      }).pipe(Effect.scoped, Effect.provide(TestClock.layer())),
    );
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
