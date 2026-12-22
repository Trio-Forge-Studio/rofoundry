import { assert, it, vi } from "@effect/vitest";
import type { ResourcePreset, ResourceState } from "@rofoundry/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Stream from "effect/Stream";
import {
  resourcePresetAtom,
  resourcesAtom,
  runtime,
  Session,
  setResourcePresetAtom,
} from "./atoms.ts";

const open = (client: object) => {
  const session = Context.makeUnsafe(new Map([[Session.key, { client }]]));
  const registry = AtomRegistry.make({ initialValues: [[runtime, AsyncResult.success(session)]] });
  registry.mount(runtime);
  return registry;
};

it("opens on the last sample while the next one is taken", async () => {
  const state = {
    computer: { cpu: 0.5, memoryBytes: 1, totalBytes: 2 },
    app: { cpu: 0.1, memoryBytes: 1 },
    threads: [],
  } satisfies ResourceState;
  const samples = [Stream.concat(Stream.succeed(state), Stream.never), Stream.never];
  const registry = open({ watchResources: () => samples.shift() });
  const close = registry.mount(resourcesAtom);
  await vi.waitFor(() => assert.isTrue(AsyncResult.isSuccess(registry.get(resourcesAtom))));
  close();
  await vi.waitFor(() => assert.isFalse(registry.getNodes().has(resourcesAtom)));

  registry.mount(resourcesAtom);
  assert.deepEqual(AsyncResult.getOrThrow(registry.get(resourcesAtom)), state);
  assert.lengthOf(samples, 0);
});

it("shows a chosen preset at once, and the saved one again when the server refuses it", async () => {
  let saved: ResourcePreset = "automatic";
  let answer = (_accepted: boolean) => {};
  const registry = open({
    resourcePreset: () => Effect.sync(() => saved),
    setResourcePreset: ({ preset }: { preset: ResourcePreset }) =>
      Effect.callback<void, string>((resume) => {
        answer = (accepted) => {
          if (accepted) saved = preset;
          resume(accepted ? Effect.void : Effect.fail("refused"));
        };
      }),
  });
  registry.mount(resourcePresetAtom);
  registry.mount(setResourcePresetAtom);
  const shown: ResourcePreset[] = [];
  registry.subscribe(
    resourcePresetAtom,
    (result) => {
      const preset = AsyncResult.getOrThrow(result);
      if (preset !== shown.at(-1)) shown.push(preset);
    },
    { immediate: true },
  );
  const settled = () =>
    vi.waitFor(() => assert.isFalse(registry.get(setResourcePresetAtom).waiting));

  registry.set(setResourcePresetAtom, "economy");
  assert.deepEqual(shown, ["automatic", "economy"]);
  answer(true);
  await settled();
  assert.deepEqual(shown, ["automatic", "economy"]);

  registry.set(setResourcePresetAtom, "performance");
  assert.deepEqual(shown, ["automatic", "economy", "performance"]);
  answer(false);
  await settled();
  assert.deepEqual(shown, ["automatic", "economy", "performance", "economy"]);
  assert.isTrue(AsyncResult.isFailure(registry.get(setResourcePresetAtom)));
});
