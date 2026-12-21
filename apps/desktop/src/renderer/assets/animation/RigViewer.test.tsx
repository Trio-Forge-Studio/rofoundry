// @vitest-environment happy-dom
import { RegistryContext } from "@effect/atom-react";
import { ThreadId, type RigEntry, type RigModel } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RigViewer from "./RigViewer.tsx";
import { guardian } from "./guardian.ts";
import { moth } from "./moth.ts";
import { rigPlayback, type PlaybackClip } from "@rofoundry/contracts/motion";

const rpc = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  const makeFiles = () => Atom.make<AsyncResult.AsyncResult<readonly RigEntry[]>>(Result.initial());
  const worktrees = new Map<ThreadId, ReturnType<typeof makeFiles>>();
  function files(threadId: ThreadId) {
    let atom = worktrees.get(threadId);
    if (!atom) {
      atom = makeFiles();
      worktrees.set(threadId, atom);
    }
    return atom;
  }
  return { files, listRigs: vi.fn(({ threadId }: { threadId: ThreadId }) => files(threadId)) };
});

const gl = vi.hoisted(() => {
  const scene = {
    draw: vi.fn(),
    setClip: vi.fn(),
    setLight: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
  };
  return { ...scene, mount: vi.fn((_canvas: HTMLCanvasElement, _clip: PlaybackClip) => scene) };
});

vi.mock("../../atoms.ts", () => ({
  runtime: { atom: (atom: ReturnType<typeof rpc.files>) => atom },
  Session: { use: (fn: (value: { client: typeof rpc }) => unknown) => fn({ client: rpc }) },
}));
vi.mock("./scene.ts", () => ({ mountAnimation: gl.mount }));

const thread = ThreadId.make("00000000-0000-4000-8000-000000000001");
const otherThread = ThreadId.make("00000000-0000-4000-8000-000000000002");
const file = "beacon.rig.json";
const model = {
  version: 1,
  name: "Beacon",
  rootHeight: 0,
  joints: [
    {
      name: "Lamp",
      parent: "HumanoidRootPart",
      offset: [0, 0, 0],
      parts: [{ shape: "Ball", size: [1, 1, 1], position: [0, 0, 0], color: "#39ECCD" }],
    },
  ],
  clips: [
    { name: "Pulse", duration: 1, loop: true, tracks: [] },
    { name: "Sweep", duration: 2, loop: true, tracks: [] },
  ],
} as const satisfies RigModel;

let registry: AtomRegistry.AtomRegistry;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 0),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  registry = AtomRegistry.make();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  registry.dispose();
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(threadId: ThreadId | undefined) {
  act(() =>
    root.render(
      <RegistryContext value={registry}>
        <RigViewer threadId={threadId} />
      </RegistryContext>,
    ),
  );
}

function publish(entries: readonly RigEntry[], threadId = thread) {
  act(() => registry.set(rpc.files(threadId), AsyncResult.success(entries)));
}

function title() {
  return host.querySelector("h2")?.textContent;
}

function download() {
  return host.querySelector<HTMLButtonElement>(".animation-export");
}

function pickMotion(name: string) {
  act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Motion"]')!.click());
  const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
    (item) => item.textContent?.trim() === name,
  );
  expect(option).toBeDefined();
  act(() => option!.click());
}

it("follows worktree rigs and keeps examples selectable with keyboard focus", () => {
  open(undefined);
  expect(rpc.listRigs).not.toHaveBeenCalled();
  expect(title()).toBe(guardian.name);

  publish([]);
  open(thread);
  expect(rpc.listRigs).toHaveBeenCalledWith({ threadId: thread });
  expect(title()).toBe(guardian.name);
  publish([{ file, model }]);
  expect(title()).toBe(model.name);
  expect(gl.mount).toHaveBeenLastCalledWith(
    host.querySelector("canvas"),
    rigPlayback(model, model.clips[0]),
  );

  host.querySelector("details")!.open = true;
  act(() => host.querySelector<HTMLButtonElement>(`button[title="${moth.name}"]`)!.click());
  expect(title()).toBe(moth.name);
  const selected = host.querySelector(`button[title="${moth.name}"]`);
  expect(selected?.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(selected);
  publish([{ file, model: { ...model, name: "Revised Beacon" } }]);
  expect(title()).toBe(moth.name);
});

it("switches motions and bind pose in place and preserves the selected motion on revision", () => {
  publish([{ file, model }]);
  open(thread);
  const canvas = host.querySelector("canvas");
  pickMotion("Sweep");
  expect(gl.setClip).toHaveBeenLastCalledWith(rigPlayback(model, model.clips[1]));
  const timeline = host.querySelector<HTMLInputElement>('input[type="range"]')!;
  act(() => {
    timeline.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
  });
  expect(timeline.valueAsNumber).toBe(2);
  const shorter = { ...model.clips[1], duration: 0.5 };
  const revised = { ...model, clips: [model.clips[0], shorter] };
  publish([{ file, model: revised }]);
  expect(gl.setClip).toHaveBeenLastCalledWith(rigPlayback(revised, shorter));
  expect(timeline.valueAsNumber).toBe(0.5);
  pickMotion("Bind pose");
  expect(gl.setClip).toHaveBeenLastCalledWith(rigPlayback(revised));
  expect(host.querySelector("canvas")).toBe(canvas);
  expect(gl.dispose).not.toHaveBeenCalled();
});

it("keeps the last good revision during errors and clears deleted and switched worktree files", () => {
  publish([{ file, model }]);
  open(thread);
  const canvas = host.querySelector("canvas");
  publish([{ file, model: structuredClone(model) }]);
  expect(gl.setClip).not.toHaveBeenCalled();
  const invalid = { file, error: "Lamp has an invalid offset" };
  publish([invalid]);
  expect(title()).toBe(model.name);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(invalid.error);
  expect(download()?.disabled).toBe(true);

  const repaired = { ...model, name: "Repaired Beacon" };
  publish([{ file, model: repaired }]);
  expect(title()).toBe(repaired.name);
  expect(download()?.disabled).toBe(false);
  expect(host.querySelector("canvas")).toBe(canvas);
  act(() => registry.set(rpc.files(thread), AsyncResult.failure(Cause.die("connection dropped"))));
  expect(title()).toBe(repaired.name);
  expect(download()?.disabled).toBe(true);

  publish([]);
  publish([invalid]);
  expect(title()).toBe(guardian.name);
  expect(download()?.disabled).toBe(false);
  publish([{ file, model }]);
  publish([invalid], otherThread);
  open(otherThread);
  expect(rpc.listRigs).toHaveBeenCalledWith({ threadId: otherThread });
  expect(title()).toBe(guardian.name);
  expect(host.textContent).not.toContain(model.name);
});

it("polls only when visible and waits for each read to finish", () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const files = rpc.files(thread);
  const refresh = vi.spyOn(registry, "refresh").mockImplementation(() => {
    registry.set(files, AsyncResult.waiting(AsyncResult.success([])));
  });
  function show(visible: boolean) {
    hidden.mockReturnValue(!visible);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  function tick() {
    act(() => {
      vi.advanceTimersByTime(2_500);
    });
  }

  publish([]);
  open(thread);
  show(false);
  tick();
  expect(refresh).not.toHaveBeenCalled();
  show(true);
  tick();
  expect(refresh).toHaveBeenCalledExactlyOnceWith(files);
  tick();
  expect(refresh).toHaveBeenCalledTimes(1);
  publish([]);
  tick();
  expect(refresh).toHaveBeenCalledTimes(2);
  publish([]);
  open(undefined);
  tick();
  expect(refresh).toHaveBeenCalledTimes(2);
});
