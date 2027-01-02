/** @vitest-environment happy-dom */
import { ThreadId, type ArtEntry } from "@rofoundry/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ModelViewer from "./ModelViewer.tsx";
import { listSubjects } from "./subjects.ts";

const viewer = vi.hoisted(() => {
  const rest = { clip: undefined, time: 0, duration: 0, playing: false };
  const listeners = new Set<() => void>();
  let state: { clip: string | undefined; time: number; duration: number; playing: boolean } = rest;
  function publish(next: typeof state) {
    state = next;
    for (const listener of listeners) listener();
  }
  return {
    rest,
    publish,
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    mount: vi.fn(),
    show: vi.fn(),
    play: vi.fn(),
    mark: vi.fn(),
    hide: vi.fn(),
  };
});
vi.mock("./stage.ts", () => ({
  atRest: viewer.rest,
  mountStage: viewer.mount,
}));
vi.mock("./glb.ts", () => ({
  openGlb: async () => ({ scenes: [] }),
  disposeGlb: vi.fn(),
}));

const thread = ThreadId.make("00000000-0000-4000-8000-000000000001");
const knight: ArtEntry = {
  file: "knight",
  name: "Knight",
  kind: "model",
  rig: "R15",
  joints: ["Waist"],
  duration: 0,
  loop: false,
  sha256: "a".repeat(64),
};
const slash: ArtEntry = {
  ...knight,
  file: "slash",
  name: "Slash",
  kind: "animation",
  duration: 1.5,
  sha256: "b".repeat(64),
};
const classic: ArtEntry = {
  ...knight,
  file: "classic",
  name: "Classic",
  rig: "R6",
  sha256: "d".repeat(64),
};

function mount(clean: (callback: () => void) => void) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  vi.clearAllMocks();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  clean(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const api = {
    artPreview: vi.fn(async (_input: unknown, _signal: AbortSignal) => "AA=="),
    commentArt: vi.fn(async () => undefined),
  };
  viewer.publish(viewer.rest);
  viewer.show.mockReturnValue({
    parts: [
      { name: "LeftArm", triangles: 20 },
      { name: "Head", triangles: 40 },
    ],
    triangles: 60,
    size: [2, 5, 1],
    hasBones: true,
  });
  viewer.play.mockImplementation((clip: string | undefined) =>
    viewer.publish(clip ? { clip, time: 0, duration: 1.5, playing: true } : viewer.rest),
  );
  const added = new Set<string>();
  viewer.mount.mockImplementation(() => ({
    ...viewer,
    has: (id: string) => added.has(id),
    add: (id: string) => void added.add(id),
    look: vi.fn(),
    bones: vi.fn(),
    dispose: vi.fn(),
  }));
  const ask = vi.fn();
  const onThread = vi.fn();
  const refresh = vi.fn();

  const show = (entries: readonly ArtEntry[], file: string, listError = "") => {
    const { own, presets } = listSubjects(entries);
    const subject = [...own, ...presets].find(
      ({ id, clips }) => id === file || clips.some((clip) => clip.file === file),
    )!;
    return act(async () =>
      root.render(
        <ModelViewer
          threadId={thread}
          subject={subject}
          initialFile={file}
          listError={listError}
          refresh={refresh}
          api={api}
          ask={ask}
          onThread={onThread}
        />,
      ),
    );
  };
  function button(name: string) {
    return [...host.querySelectorAll("button")].find((item) => item.textContent?.trim() === name);
  }
  async function press(name: string) {
    const target = button(name);
    if (!target) throw new Error("Missing button " + name);
    await act(async () => target.click());
  }
  async function write(text: string) {
    await act(async () => {
      const field = host.querySelector("textarea")!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        field,
        text,
      );
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  return { api, ask, onThread, refresh, show, press, button, write, host };
}

const loaded = (api: ReturnType<typeof mount>["api"]) =>
  api.artPreview.mock.calls.map(([input]) => input);

it("shows a model, then its clips on the same stage", async ({ onTestFinished }) => {
  const { api, show, press, button, host } = mount(onTestFinished);
  await show([knight, slash, classic], "knight");
  await vi.waitFor(() => expect(loaded(api)).toHaveLength(2));
  expect(loaded(api)).toEqual([
    { threadId: thread, file: "knight", sha256: knight.sha256 },
    { threadId: thread, file: "slash", sha256: slash.sha256 },
  ]);
  // An action does not play before someone asks for it.
  expect(viewer.play).toHaveBeenLastCalledWith(undefined, false);
  expect(host.textContent).toContain("60 triangles · 2 × 5 × 1 studs");
  await press("Slash");
  await vi.waitFor(() => expect(viewer.play).toHaveBeenLastCalledWith(slash.sha256, false));
  expect(button("Slash")?.getAttribute("aria-pressed")).toBe("true");

  await show([knight, slash, classic], "classic");
  await vi.waitFor(() => expect(viewer.show).toHaveBeenCalledTimes(2));
  expect(button("Slash")).toBeUndefined();
  expect(viewer.mount).toHaveBeenCalledTimes(1);
});

it("tells the agent which moment and which part the person means", async ({ onTestFinished }) => {
  const { api, show, press, write, onThread, host } = mount(onTestFinished);
  await show([knight, slash], "knight");
  await vi.waitFor(() => expect(host.textContent).toContain("Left arm"));
  await press("Slash");
  await vi.waitFor(() => expect(viewer.state().clip).toBe(slash.sha256));
  await act(async () => viewer.publish({ ...viewer.state(), playing: false, time: 0.5 }));
  await press("Left arm20");
  expect(viewer.mark).toHaveBeenLastCalledWith("LeftArm");
  await write("Raise it higher");
  await press("Send");
  expect(api.commentArt).toHaveBeenCalledWith(
    thread,
    "knight",
    "Animation: art/slash at 0.50 s\nPart: LeftArm\nRaise it higher",
  );
  await press("Open the thread");
  expect(onThread).toHaveBeenCalledWith(thread);

  const detach = (label: string) =>
    act(async () => host.querySelector<HTMLElement>(`[aria-label="Remove ${label}"]`)!.click());
  await detach("Slash · 0.5 s");
  await detach("Left arm");
  await write("Make it blue");
  await press("Send");
  expect(api.commentArt).toHaveBeenLastCalledWith(thread, "knight", "Make it blue");
});

it("keeps the previous model on stage while its revision cannot load", async ({
  onTestFinished,
}) => {
  const { api, show, host, press } = mount(onTestFinished);
  await show([knight], "knight");
  await vi.waitFor(() => expect(viewer.show).toHaveBeenCalledTimes(1));
  api.artPreview.mockRejectedValueOnce(new Error("File missing"));
  await show([{ ...knight, sha256: "e".repeat(64) }], "knight");
  await vi.waitFor(() => expect(host.textContent).toContain("Preview unavailable"));
  expect(host.querySelector("details")?.textContent).toContain("File missing");
  expect(host.textContent).toContain("Left arm");
  await press("Retry");
  await vi.waitFor(() => expect(viewer.show).toHaveBeenCalledTimes(2));
  // The same model keeps its view.
  expect(viewer.show).toHaveBeenLastCalledWith(expect.anything(), ["Waist"], true);
  expect(host.textContent).not.toContain("Preview unavailable");
});

it("shows where an asset stands on Roblox, and never offers an upload", async ({
  onTestFinished,
}) => {
  const { show, host, button } = mount(onTestFinished);
  const status = () => host.querySelector('[data-slot="status"]')?.textContent;
  await show([knight], "knight");
  expect(status()).toBe("New");
  await show([{ ...knight, roblox: { id: "123", current: false } }], "knight");
  expect(status()).toBe("Changed since the last publication");
  await show([{ ...knight, roblox: { id: "123", current: true } }], "knight");
  expect(status()).toBe("On Roblox");
  expect(button("Accept")).toBeUndefined();
});

it("plays an opened clip at once, and keeps the model when the worktree cannot be read", async ({
  onTestFinished,
}) => {
  const { ask, refresh, show, press, button, host } = mount(onTestFinished);
  await show([knight, slash], "slash");
  expect(host.querySelector("h2")?.textContent).toBe("Knight");
  expect(button("Slash")?.getAttribute("aria-pressed")).toBe("true");
  await press("Animation");
  expect(ask).toHaveBeenCalledWith(expect.stringContaining("(art/knight)"), "knight");

  await show([knight, slash], "slash", "Folder missing");
  expect(host.textContent).toContain("Models unavailable");
  await press("Retry");
  expect(refresh).toHaveBeenCalledOnce();
  expect(host.querySelector("h2")?.textContent).toBe("Knight");

  await show([], "R15");
  await press("Animation");
  expect(ask).toHaveBeenLastCalledWith(expect.stringContaining("for the character R15"), undefined);
});
