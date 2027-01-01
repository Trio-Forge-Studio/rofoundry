// @vitest-environment happy-dom
import { RegistryContext } from "@effect/atom-react";
import type { Provider, ProviderInfo } from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Stands for the server: each discovery waits until the test answers it. */
const server = vi.hoisted(() => ({ asked: [] as ((info: unknown) => void)[] }));

vi.mock("./atoms.ts", async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Context = await import("effect/Context");
  const Effect = await import("effect/Effect");
  const Layer = await import("effect/Layer");
  class Session extends Context.Service<
    Session,
    { client: { providerInfo: (input: unknown) => unknown } }
  >()("test/Session") {}
  const providerInfo = () =>
    Effect.promise(() => new Promise((resolve) => server.asked.push(resolve)));
  return { Session, runtime: Atom.runtime(Layer.succeed(Session, { client: { providerInfo } })) };
});

const key = "provider-settings-v1";
const info = (status: ProviderInfo["status"], ...models: string[]): ProviderInfo => ({
  status,
  version: "",
  plan: "",
  runtimePath: "",
  models: models.map((id) => ({ id, name: id.toUpperCase() })),
  limits: [],
});
let root: Root | undefined;
let id: Provider;

const close = () => {
  act(() => root?.unmount());
  root = undefined;
};

/** Starts the app again on the same saved settings. */
async function launch() {
  close();
  vi.resetModules();
  server.asked = [];
  const { useModelCatalog } = await import("./useModelCatalog.ts");
  const providers = await import("./providers.ts");
  let catalog: ReturnType<typeof useModelCatalog> | undefined;
  function Probe() {
    const current = useModelCatalog(id, true);
    useLayoutEffect(() => {
      catalog = current;
    });
    return null;
  }
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root?.render(
      <RegistryContext value={AtomRegistry.make()}>
        <Probe />
      </RegistryContext>,
    ),
  );
  return {
    ...providers,
    names: () => catalog?.models.map(({ name }) => name),
    missing: (model: string) => catalog?.missing(model),
    answer: (index: number, value: ProviderInfo) =>
      act(async () => {
        server.asked[index]?.(value);
        await new Promise((resolve) => setTimeout(resolve));
      }),
  };
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  id = "claude";
});
afterEach(close);

it.each(["claude", "codex"] as const)(
  "knows the %s models at the next launch, until the provider removes one",
  async (provider) => {
    id = provider;
    await (await launch()).answer(0, info("connected", "old", "new"));

    const second = await launch();
    expect(second.names()).toEqual(["OLD", "NEW"]);
    expect(second.missing("old")).toBe(false);
    await second.answer(0, info("connected", "new"));
    expect(second.missing("old")).toBe(true);

    const third = await launch();
    expect(third.missing("old")).toBe(true);
    expect(third.missing("new")).toBe(false);
  },
);

it("calls a model missing only on evidence when no list was ever saved", async () => {
  const app = await launch();
  expect(app.missing("model")).toBe(false);
  await app.answer(0, info("unavailable"));
  expect(app.missing("model")).toBe(false);
  act(() => app.change("claude", { hidden: ["model"] }));
  expect(app.missing("model")).toBe(true);
});

it("offers nothing but custom models while the provider is signed out, and keeps its list", async () => {
  const first = await launch();
  await first.answer(0, info("connected", "model"));
  act(() => first.change("claude", { custom: ["custom"] }));

  const signedOut = await launch();
  await signedOut.answer(0, info("signedOut"));
  expect(signedOut.missing("model")).toBe(true);
  expect(signedOut.missing("custom")).toBe(false);

  expect((await launch()).names()).toEqual(["custom", "MODEL"]);
});

it("keeps the saved list when a discovery fails", async () => {
  await (await launch()).answer(0, info("connected", "model"));
  const app = await launch();
  await app.answer(0, info("unavailable"));
  expect(app.names()).toEqual(["MODEL"]);
  expect(app.missing("gone")).toBe(true);
});

it("ignores an answer for the account used before a switch", async () => {
  const app = await launch();
  await act(async () => app.accountChanged("claude"));
  await app.answer(0, info("connected", "before"));
  expect(localStorage.getItem(key)).not.toContain("before");
  expect(app.missing("after")).toBe(false);
  await app.answer(1, info("connected", "after"));
  expect(app.names()).toEqual(["AFTER"]);
  expect((await launch()).names()).toEqual(["AFTER"]);
});
