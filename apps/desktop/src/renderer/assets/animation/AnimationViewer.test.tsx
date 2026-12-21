// @vitest-environment happy-dom
import { RegistryContext } from "@effect/atom-react";
import { ThreadId, type AnimationEntry } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import AnimationViewer from "./AnimationViewer.tsx";
import { animationExamples } from "./examples.ts";

const rpc = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  const files = Atom.make<AsyncResult.AsyncResult<readonly AnimationEntry[]>>(Result.initial());
  return { files, listAnimations: vi.fn((_input: { threadId: ThreadId }) => files) };
});
vi.mock("../../atoms.ts", () => ({
  runtime: { atom: (atom: typeof rpc.files) => atom },
  Session: { use: (fn: (value: { client: typeof rpc }) => unknown) => fn({ client: rpc }) },
}));
vi.mock("./scene.ts", () => ({
  mountAnimation: () => ({ draw: vi.fn(), setClip: vi.fn(), setLight: vi.fn(), dispose: vi.fn() }),
}));

it("follows a new clip, keeps the last pose through a broken edit and drops it on deletion", ({
  onTestFinished,
}) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const registry = AtomRegistry.make();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  onTestFinished(() => {
    act(() => root.unmount());
    registry.dispose();
    host.remove();
    vi.unstubAllGlobals();
  });
  const threadId = ThreadId.make(crypto.randomUUID());
  function publish(entries: readonly AnimationEntry[]) {
    act(() => registry.set(rpc.files, AsyncResult.success(entries)));
  }
  const file = "salute.animation.json";
  const clip = { ...animationExamples[0]!, name: "Salute" };
  const bad = { file, error: "Invalid Head key" };
  publish([]);
  act(() =>
    root.render(
      <RegistryContext value={registry}>
        <AnimationViewer threadId={threadId} />
      </RegistryContext>,
    ),
  );
  expect(rpc.listAnimations).toHaveBeenCalledWith({ threadId });
  const name = () => host.querySelector("h2")?.textContent;
  expect(name()).toBe(animationExamples[0]!.name);
  publish([{ file, clip }]);
  expect(name()).toBe("Salute");
  const canvas = host.querySelector("canvas");
  expect(canvas).not.toBeNull();
  publish([bad]);
  expect(host.textContent).toContain(bad.error);
  expect(host.querySelector<HTMLButtonElement>(".animation-export")?.disabled).toBe(true);
  expect(name()).toBe("Salute");
  publish([{ file, clip: { ...clip, name: "New salute" } }]);
  expect(name()).toBe("New salute");
  expect(host.querySelector("canvas")).toBe(canvas);
  expect(host.querySelector<HTMLButtonElement>(".animation-export")?.disabled).toBe(false);
  publish([]);
  publish([bad]);
  expect(name()).toBe(animationExamples[0]!.name);
  expect(host.textContent).not.toContain("New salute");
});
