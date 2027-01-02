// @vitest-environment happy-dom
import { exampleVfx, type Vfx, type VfxEntry } from "@rofoundry/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VfxViewer from "./VfxViewer.tsx";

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

vi.mock("./scene.ts", () => ({ mountVfx: gl.mount }));

const file = "flare.vfx.json";
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let hide: (hidden: boolean) => void;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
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

const refresh = vi.fn();

function show(entry: VfxEntry, listError = "") {
  act(() => root.render(<VfxViewer entry={entry} listError={listError} refresh={refresh} />));
}

function button(name: string) {
  const target = Array.from(document.querySelectorAll("button")).find(
    (item) => item.getAttribute("aria-label") === name,
  );
  if (!target) throw new Error("Missing button " + name);
  return target;
}

const text = (name: string) =>
  Array.from(document.querySelectorAll("button")).find((item) => item.textContent === name)!;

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
  show({ file, effect: exampleVfx });
  const canvas = document.querySelector("canvas");
  expect(gl.mount).toHaveBeenCalledWith(canvas, exampleVfx);
  act(() => button("Pause").click());
  scrub(0.5);
  show({ file, effect: structuredClone(exampleVfx) });
  expect(gl.setEffect).not.toHaveBeenCalled();
  show({ file, error: "Layer Sparks needs a longer lifetime" });
  expect(document.body.textContent).toContain(file);
  expect(document.body.textContent).toContain("Layer Sparks needs a longer lifetime");
  expect(document.body.textContent).toContain("Showing the last valid version");
  expect(document.querySelector("h2")?.textContent).toBe(exampleVfx.name);
  const revised = { ...exampleVfx, name: "Revised Flare" };
  show({ file, effect: revised });
  expect(document.querySelector("h2")?.textContent).toBe("Revised Flare");
  expect(document.body.textContent).not.toContain("Showing the last valid version");
  expect(gl.setEffect).toHaveBeenCalledExactlyOnceWith(revised);
  expect(gl.draw).toHaveBeenLastCalledWith(0.5, new Set());
  expect(document.querySelector("canvas")).toBe(canvas);
  expect(gl.dispose).not.toHaveBeenCalled();
  show({ file, effect: revised }, "Folder missing");
  expect(document.body.textContent).toContain("Effects unavailable");
  act(() => text("Retry").click());
  expect(refresh).toHaveBeenCalledOnce();
});

it("pauses while hidden, scrubs to the chosen time and replays with the chosen layers", () => {
  show({ file, effect: exampleVfx });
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
  show({ file, effect: exampleVfx });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("WebGL 2");
  expect(button("Pause").disabled).toBe(true);
  act(() => text("Retry").click());
  expect(gl.mount).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(button("Pause").disabled).toBe(false);
});

it("names a file that was never valid", () => {
  show({ file, error: "Unexpected token" });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Cannot read " + file);
  expect(gl.mount).not.toHaveBeenCalled();
  show({ file, effect: exampleVfx });
  expect(document.querySelector("h2")?.textContent).toBe(exampleVfx.name);
});
