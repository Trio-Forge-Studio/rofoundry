/** @vitest-environment happy-dom */
import { RegistryContext } from "@effect/atom-react";
import { ThreadId, type ArtEntry, type ArtRow } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ArtLibrary from "./ArtLibrary.tsx";

const rpc = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  const files = Atom.family((_threadId: string) =>
    Atom.make<AsyncResult.AsyncResult<readonly ArtRow[], Error>>(Result.initial()).pipe(
      Atom.keepAlive,
    ),
  );
  return { files, listArt: vi.fn(({ threadId }: { threadId: ThreadId }) => files(threadId)) };
});

const viewer = vi.hoisted(() => ({ mount: vi.fn(), replace: vi.fn() }));
vi.mock("../../atoms.ts", () => ({
  runtime: { atom: (atom: ReturnType<typeof rpc.files>) => atom },
  Session: { use: (fn: (value: { client: typeof rpc }) => unknown) => fn({ client: rpc }) },
}));
vi.mock("./artScene.ts", () => ({ mountArt: viewer.mount }));
vi.mock("./glb.ts", () => ({
  openPreview: async () => ({ scenes: [] }),
  disposeGlb: vi.fn(),
}));

const thread = ThreadId.make("00000000-0000-4000-8000-000000000001");
const second = ThreadId.make("00000000-0000-4000-8000-000000000002");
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
const guard: ArtEntry = { ...knight, file: "guard", name: "Guard", sha256: "c".repeat(64) };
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
  const registry = AtomRegistry.make();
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
  viewer.mount.mockImplementation(() => ({
    replace: viewer.replace,
    dispose: vi.fn(),
    speed: vi.fn(),
  }));

  const publish = (threadId: ThreadId, entries: readonly ArtRow[]) =>
    act(async () => registry.set(rpc.files(threadId), AsyncResult.success(entries)));
  const show = (kind: ArtEntry["kind"], threadId?: ThreadId, initialFile?: string) =>
    act(async () =>
      root.render(
        <RegistryContext value={registry}>
          <ArtLibrary kind={kind} threadId={threadId} initialFile={initialFile} api={api} />
        </RegistryContext>,
      ),
    );
  function button(name: string) {
    return [...host.querySelectorAll("button")].find((item) => item.textContent?.trim() === name);
  }
  async function press(name: string) {
    const target = button(name);
    if (!target) throw new Error("Missing button " + name);
    await act(async () => target.click());
  }
  async function pair(file: string) {
    await act(async () => {
      const field = host.querySelector("select")!;
      field.value = file;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  return { api, publish, show, press, button, pair, host };
}

it("plays a clip on a chosen model and explains the incompatible R6 model", async ({
  onTestFinished,
}) => {
  const { api, publish, show, pair, host } = mount(onTestFinished);
  const loaded = () => api.artPreview.mock.calls.map(([input]) => input);
  await publish(thread, [knight, slash, guard, classic]);
  await show("model", thread);
  await vi.waitFor(() => expect(viewer.replace, host.textContent ?? "").toHaveBeenCalled());
  const model = { threadId: thread, file: "knight", sha256: knight.sha256 };
  const clip = { threadId: thread, file: "slash", sha256: slash.sha256 };
  expect(loaded()).toEqual([model]);
  api.artPreview.mockClear();
  await pair("slash");
  expect(loaded()).toEqual([model, clip]);

  api.artPreview.mockClear();
  await show("animation", thread);
  expect(host.querySelector<HTMLOptionElement>('option[value="classic"]')?.disabled).toBe(true);
  expect(host.querySelector('option[value="classic"]')?.textContent).toContain(
    "The clip requires R15. The model uses R6.",
  );
  expect(loaded()).toEqual([clip]);
  api.artPreview.mockClear();
  await pair("guard");
  expect(loaded()).toEqual([{ threadId: thread, file: "guard", sha256: guard.sha256 }, clip]);
  expect(viewer.mount).toHaveBeenCalledTimes(1);
});

it("keeps the previous preview while a revised model cannot load", async ({ onTestFinished }) => {
  const { api, publish, show, host, press } = mount(onTestFinished);
  await publish(thread, [knight]);
  await show("model", thread);
  await vi.waitFor(() => expect(viewer.replace).toHaveBeenCalledTimes(1));
  api.artPreview.mockRejectedValueOnce(new Error("File missing"));
  await publish(thread, [{ ...knight, sha256: "e".repeat(64) }]);
  await vi.waitFor(() => expect(host.textContent).toContain("File missing"));
  expect(host.textContent).toContain("Showing the last valid preview of Knight");
  await press("Retry");
  await vi.waitFor(() => expect(host.textContent).not.toContain("last valid preview"));
});

it("shows where an asset stands on Roblox and offers a comment, never an upload", async ({
  onTestFinished,
}) => {
  const { publish, show, host, button } = mount(onTestFinished);
  const status = () => host.querySelector(".art-status")?.textContent;
  await publish(thread, [knight]);
  await show("model", thread);
  expect(status()).toBe("New");
  await publish(thread, [{ ...knight, roblox: { id: "123", current: false } }]);
  expect(status()).toBe("Changed since the last publication");
  await publish(thread, [{ ...knight, roblox: { id: "123", current: true } }]);
  expect(status()?.trim()).toBe("On Roblox 123");
  expect(button("Accept")).toBeUndefined();
  expect(button("Send")).toBeDefined();
});

it("names an unreadable asset and keeps the others available", async ({ onTestFinished }) => {
  const { publish, show, host, button } = mount(onTestFinished);
  await publish(thread, [{ file: "broken", error: "Invalid manifest" }, knight]);
  await show("model", thread);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Cannot read broken.");
  expect(button("KnightR15")).toBeDefined();
});

it("keeps the active selection scoped to each thread and offers both empty-worktree presets", async ({
  onTestFinished,
}) => {
  const { api, publish, show, press, host, button } = mount(onTestFinished);
  await show("animation");
  expect(button("R6")).toBeDefined();
  expect(button("R15")).toBeDefined();
  expect(api.artPreview).not.toHaveBeenCalled();
  await publish(second, []);
  await show("animation", second);
  await press("R15");
  expect(api.artPreview).toHaveBeenLastCalledWith(
    { threadId: second, file: "R15", sha256: "" },
    expect.any(AbortSignal),
  );
  await publish(thread, [knight, slash]);
  await show("animation", thread, "slash");
  expect(button("SlashR15")?.getAttribute("aria-pressed")).toBe("true");
  await show("animation", second);
  expect(button("R15")?.getAttribute("aria-pressed")).toBe("true");
  expect(host.textContent).not.toContain("Slash");
  await show("animation", thread);
  expect(host.textContent).toContain("Slash");
});
