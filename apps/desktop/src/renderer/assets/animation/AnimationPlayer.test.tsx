// @vitest-environment happy-dom
import { RegistryContext } from "@effect/atom-react";
import type { AnimationClip } from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnimationPlayer } from "./AnimationPlayer.tsx";

const gl = vi.hoisted(() => {
  const scene = {
    draw: vi.fn(),
    setClip: vi.fn(),
    dispose: vi.fn(),
    reset: vi.fn(),
    setLight: vi.fn(),
  };
  return { ...scene, mount: vi.fn(() => scene) };
});

const download = vi.hoisted(() => vi.fn());
vi.mock("./scene.ts", () => ({ mountAnimation: gl.mount }));
vi.mock("./export.ts", () => ({ downloadAnimation: download }));

const clip = {
  version: 1,
  name: "Wave",
  rig: "R15",
  duration: 1.2345,
  loop: false,
  tracks: [
    { joint: "RightHand", keys: [{ time: 0, rotation: [0, 0, 20] }] },
    {
      joint: "Head",
      keys: [
        { time: 0.1111, rotation: [0, 0, 0] },
        { time: 1.2345, rotation: [0, 0, 30] },
      ],
    },
  ],
} as const satisfies AnimationClip;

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
  registry.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(animation: AnimationClip = clip, stale = false) {
  act(() =>
    root.render(
      <RegistryContext value={registry}>
        <AnimationPlayer
          clip={animation}
          source="animations/wave.animation.json"
          stale={stale}
          library={<h3>Project clips</h3>}
        />
      </RegistryContext>,
    ),
  );
}

function button(name: string) {
  const target = Array.from(document.querySelectorAll("button")).find(
    (item) => item.getAttribute("aria-label") === name || item.textContent?.trim() === name,
  );
  if (!target) throw new Error("Missing button " + name);
  return target;
}

function click(name: string) {
  act(() => button(name).click());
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

function press(element: Element, key: string) {
  act(() => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

function frame(time: number) {
  const scheduled = [...frames.values()];
  frames.clear();
  act(() => scheduled.forEach((draw) => draw(time)));
}

it("keeps the preview through a stale file, clamps a shorter repair, and exports only valid data", () => {
  open();
  const canvas = document.querySelector("canvas");
  expect(gl.mount).toHaveBeenCalledWith(canvas, clip);
  expect(document.querySelector("h2")?.textContent).toBe("Wave");
  expect(document.querySelector("aside")?.textContent).toContain("Project clips");
  expect(document.body.textContent).toContain("animations/wave.animation.json");
  expect(document.body.textContent).toContain("R15");
  scrub(1);
  expect(gl.draw).toHaveBeenLastCalledWith(1, "RightHand", false);

  open(clip, true);
  expect(document.querySelector('[role="status"]')?.textContent).toContain("last valid clip");
  expect(button("Download .rbxmx").disabled).toBe(true);
  click("Download .rbxmx");
  expect(download).not.toHaveBeenCalled();

  const repaired = {
    ...clip,
    duration: 0.6,
    tracks: clip.tracks.slice(0, 1),
  } satisfies AnimationClip;
  open(repaired);
  expect(gl.setClip).toHaveBeenCalledExactlyOnceWith(repaired);
  expect(gl.draw).toHaveBeenLastCalledWith(0.6, "RightHand", false);
  expect(document.querySelector("canvas")).toBe(canvas);
  expect(gl.dispose).not.toHaveBeenCalled();
  expect(gl.reset).not.toHaveBeenCalled();
  expect(document.querySelector('[role="status"]')).toBeNull();
  click("Download .rbxmx");
  expect(download).toHaveBeenCalledExactlyOnceWith(repaired);
});

it("highlights a joint and seeks its exact key times and clip endpoints", () => {
  open();
  const head = document.querySelectorAll<HTMLButtonElement>(".animation-track")[1]!;
  act(() => head.click());
  expect(head.getAttribute("aria-pressed")).toBe("true");
  expect(gl.draw).toHaveBeenLastCalledWith(0, "Head", false);
  click("Joint overlay");
  expect(gl.draw).toHaveBeenLastCalledWith(0, "Head", true);
  click("Switch to a light stage");
  expect(gl.setLight).toHaveBeenLastCalledWith(true);
  click("Go to key at 0.1111 s");
  expect(gl.draw).toHaveBeenLastCalledWith(0.1111, "Head", true);
  click("Next key");
  expect(gl.draw).toHaveBeenLastCalledWith(clip.duration, "Head", true);
  expect(button("Next key").disabled).toBe(true);
  click("Previous key");
  expect(gl.draw).toHaveBeenLastCalledWith(0.1111, "Head", true);
  const range = document.querySelector("input[type=range]")!;
  press(range, "End");
  expect(gl.draw).toHaveBeenLastCalledWith(clip.duration, "Head", true);
  press(range, "Home");
  expect(gl.draw).toHaveBeenLastCalledWith(0, "Head", true);
  expect(frames.size).toBe(0);
});

it("stops at the final pose, steps one frame, and loops only with the override", () => {
  open();
  frame(10);
  frame(1_510);
  expect(gl.draw).toHaveBeenLastCalledWith(clip.duration, "RightHand", false);
  expect(frames.size).toBe(0);
  expect(button("Loop").getAttribute("aria-pressed")).toBe("false");
  const canvas = document.querySelector("canvas")!;
  press(canvas, ",");
  expect(gl.draw).toHaveBeenLastCalledWith(clip.duration - 1 / 30, "RightHand", false);
  press(canvas, ".");
  expect(gl.draw).toHaveBeenLastCalledWith(clip.duration, "RightHand", false);
  press(canvas, "Home");
  expect(gl.reset).toHaveBeenCalledOnce();
  press(canvas, " ");
  expect(gl.draw).toHaveBeenLastCalledWith(0, "RightHand", false);

  click("Loop");
  expect(button("Loop").getAttribute("aria-pressed")).toBe("true");
  frame(2_000);
  frame(3_500);
  expect(gl.draw).toHaveBeenLastCalledWith(1.5 % clip.duration, "RightHand", false);
  click("Download .rbxmx");
  expect(download).toHaveBeenCalledExactlyOnceWith(clip);
  click("Replay");
  expect(gl.draw).toHaveBeenLastCalledWith(0, "RightHand", false);
});

it("keeps playback time when the document is hidden and when the graphics context is replaced", () => {
  open();
  frame(100);
  frame(350);
  expect(gl.draw).toHaveBeenLastCalledWith(0.25, "RightHand", false);
  hide(true);
  expect(frames.size).toBe(0);
  hide(false);
  frame(2_000);
  frame(2_125);
  expect(gl.draw).toHaveBeenLastCalledWith(0.375, "RightHand", false);

  const lost = document.querySelector("canvas")!;
  act(() => {
    lost.dispatchEvent(new Event("webglcontextlost"));
  });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("WebGL");
  expect(gl.dispose).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
  click("Retry");
  expect(document.querySelector("canvas")).not.toBe(lost);
  expect(document.activeElement).toBe(document.querySelector("canvas"));
  expect(gl.draw).toHaveBeenLastCalledWith(0.375, "RightHand", false);
  expect(gl.mount).toHaveBeenCalledTimes(2);
  expect(frames.size).toBe(1);

  act(() => root.render(null));
  expect(gl.dispose).toHaveBeenCalledTimes(2);
  expect(frames.size).toBe(0);
  hide(false);
  expect(frames.size).toBe(0);
});

it("applies the selected playback speed to elapsed time", () => {
  open();
  const speed = document.querySelector<HTMLButtonElement>('[role="combobox"]')!;
  act(() => speed.click());
  const half = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
    (option) => option.textContent?.trim() === "0.5×",
  )!;
  act(() => half.click());
  expect(speed.textContent).toContain("0.5×");
  frame(100);
  frame(500);
  expect(gl.draw).toHaveBeenLastCalledWith(0.2, "RightHand", false);
});

it("retries failed WebGL initialization on a fresh canvas", () => {
  gl.mount.mockImplementationOnce(() => {
    throw new Error("No WebGL");
  });
  open();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("WebGL");
  expect(button("Pause").disabled).toBe(true);
  click("Retry");
  expect(gl.mount).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(button("Pause").disabled).toBe(false);
});
