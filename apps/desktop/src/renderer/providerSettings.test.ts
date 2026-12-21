import { type AgentModelSettings } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { expect, it, vi } from "vitest";
import { defaults } from "./modelPreferences.ts";
import { change, setScriptModel, syncAgentModels } from "./providerSettings.ts";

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

it("syncs a separate 3D default and clears it when hidden", async () => {
  vi.stubGlobal("localStorage", { setItem: vi.fn() });
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const updates = yield* Queue.unbounded<AgentModelSettings>();
          yield* syncAgentModels((input) => Queue.offer(updates, input).pipe(Effect.asVoid));
          expect((yield* Queue.take(updates)).scriptModel).toBeUndefined();
          const model = { provider: "codex", model: "discovered" } as const;
          setScriptModel(model, [{ id: model.model, name: "Discovered" }]);
          const selected = yield* Queue.take(updates);
          expect(selected.scriptModel).toEqual(model);
          expect(selected.textModel).toBeUndefined();
          change("codex", { hidden: [model.model] });
          expect((yield* Queue.take(updates)).scriptModel).toBeUndefined();
        }),
      ),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
