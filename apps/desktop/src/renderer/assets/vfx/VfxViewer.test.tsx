// @vitest-environment happy-dom
import { RegistryContext } from "@effect/atom-react";
import { exampleVfx, ThreadId, type Vfx, type VfxEntry } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VfxViewer from "./VfxViewer.tsx";

const rpc = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  const files = Atom.make<AsyncResult.AsyncResult<readonly VfxEntry[]>>(Result.initial());
  return { files, listVfx: vi.fn((_input: { threadId: ThreadId }) => files) };
});

const gl = vi.hoisted(() => {
  const scene = {
    draw: vi.fn(),
    setEffect: vi.fn(),
    dispose: vi.fn(),
    reset: vi.fn(),
    setLight: vi.fn(),
  };
  return { ...scene, mount: vi.fn((_canvas: HTMLCanvasElement, _effect: Vfx) => scene) };
});

vi.mock("../../atoms.ts", () => ({
  runtime: { atom: (atom: typeof rpc.files) => atom },
  Session: { use: (fn: (value: { client: typeof rpc }) => unknown) => fn({ client: rpc }) },
}));
vi.mock("./scene.ts", () => ({ mountVfx: gl.mount }));

const threadId = ThreadId.make("00000000-0000-4000-8000-000000000001");
const file = "flare.vfx.json";
const second = { file: "smoke.vfx.json", effect: { ...exampleVfx, name: "Smoke" } };
let registry: AtomRegistry.AtomRegistry;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let hide: (hidden: boolean) => void;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  registry = AtomRegistry.make();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  frames = new Map();
  let counter = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++counter, callback);
    return counter;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  hide = (value) =>
    act(() => {
      hidden.mockReturnValue(value);
      document.dispatchEvent(new Event("visibilitychange"));
    });
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function publish(entries: readonly VfxEntry[]) {
  act(() => registry.set(rpc.files, AsyncResult.success(entries)));
}

function open(entries: readonly VfxEntry[]) {
  publish(entries);
  act(() =>
    root.render(
      <RegistryContext value={registry}>
        <VfxViewer threadId={threadId} />
      </RegistryContext>,
    ),
  );
}

function button(name: string) {
  const target = Array.from(document.querySelectorAll("button")).find(
    (item) => item.getAttribute("aria-label") === name,
  );
  if (!target) throw new Error("Missing button " + name);
  return target;
}

function frame(time: number) {
  const scheduled = [...frames.values()];
  frames.clear();
  act(() => scheduled.forEach((draw) => draw(time)));
}

function scrub(time: number) {
  const range = document.querySelector("input[type=range]")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      range,
      String(time),
    );
    range.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("keeps the active preview and canvas through invalid edits and applies the next valid edit", () => {
  open([{ file, effect: exampleVfx }, second]);
  expect(rpc.listVfx).toHaveBeenCalledWith({ threadId });
  const canvas = document.querySelector("canvas");
  expect(gl.mount).toHaveBeenCalledWith(canvas, exampleVfx);
  act(() => button("Pause").click());
  scrub(0.5);
  publish([{ file, effect: structuredClone(exampleVfx) }, second]);
  expect(gl.setEffect).not.toHaveBeenCalled();
  publish([{ file, error: "Layer Sparks needs a longer lifetime" }, second]);
  expect(document.body.textContent).toContain(file);
  expect(document.body.textContent).toContain("Layer Sparks needs a longer lifetime");
  expect(document.body.textContent).toContain("Showing the last valid version");
  expect(document.querySelector("h2")?.textContent).toBe(exampleVfx.name);
  const revised = { ...exampleVfx, name: "Revised Flare" };
  publish([{ file, effect: revised }, second]);
  expect(document.querySelector("h2")?.textContent).toBe("Revised Flare");
  expect(document.body.textContent).not.toContain("Showing the last valid version");
  expect(gl.setEffect).toHaveBeenCalledExactlyOnceWith(revised);
  expect(gl.draw).toHaveBeenLastCalledWith(0.5, new Set());
  expect(document.querySelector("canvas")).toBe(canvas);
  expect(gl.dispose).not.toHaveBeenCalled();
  publish([second]);
  expect(document.querySelector("h2")?.textContent).toBe("Smoke");
  expect(gl.dispose).toHaveBeenCalledTimes(1);
});

it("pauses while hidden, scrubs to the chosen time and replays with the chosen layers", () => {
  open([]);
  expect(document.body.textContent).toContain("Built-in example");
  frame(100);
  frame(350);
  expect(gl.draw).toHaveBeenLastCalledWith(0.25, new Set());
  hide(true);
  expect(frames.size).toBe(0);
  hide(false);
  frame(2_000);
  frame(2_250);
  expect(gl.draw).toHaveBeenLastCalledWith(0.5, new Set());
  scrub(0.75);
  expect(frames.size).toBe(0);
  const layer = exampleVfx.layers[0]!.name;
  act(() => button("Show " + layer).click());
  expect(gl.draw).toHaveBeenLastCalledWith(0.75, new Set([layer]));
  act(() => button("Reset camera").click());
  expect(gl.reset).toHaveBeenCalledOnce();
  act(() => button("Replay").click());
  expect(gl.draw).toHaveBeenLastCalledWith(0, new Set([layer]));
  expect(frames.size).toBe(1);
});

it("offers a working retry when WebGL initialization fails", () => {
  gl.mount.mockImplementationOnce(() => {
    throw new Error("No WebGL");
  });
  open([]);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("WebGL 2");
  expect(button("Pause").disabled).toBe(true);
  const retry = Array.from(document.querySelectorAll("button")).find(
    (item) => item.textContent === "Retry",
  )!;
  act(() => retry.click());
  expect(gl.mount).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(button("Pause").disabled).toBe(false);
});
