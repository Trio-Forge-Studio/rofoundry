/** @vitest-environment happy-dom */
import { RegistryContext } from "@effect/atom-react";
import { ThreadId, type ArtEntry } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import ArtLibrary from "./ArtLibrary.tsx";
import type { AssetsApi } from "../useAssets.ts";

const rpc = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  const files = Atom.family((_threadId: string) =>
    Atom.make<AsyncResult.AsyncResult<readonly ArtEntry[], Error>>(Result.initial()).pipe(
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
  loadGlb: async () => ({ scenes: [] }),
  disposeGlb: vi.fn(),
}));

const thread = ThreadId.make("00000000-0000-4000-8000-000000000001");
const second = ThreadId.make("00000000-0000-4000-8000-000000000002");
const knight: ArtEntry = {
  submitted: true,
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

function mount(
  clean: (callback: () => void) => void,
  creator = { type: "user", id: "42" } as const,
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  if (!Uint8Array.fromBase64)
    vi.stubGlobal(
      "Uint8Array",
      class extends Uint8Array {
        static override fromBase64(data: string) {
          return Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
        }
      },
    );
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
    uploadArt: vi.fn(async () => "123"),
    commentArt: vi.fn(async () => undefined),
    creator: vi.fn<AssetsApi["creator"]>(async () => creator),
  };
  viewer.mount.mockImplementation(() => ({
    replace: viewer.replace,
    dispose: vi.fn(),
    speed: vi.fn(),
  }));

  const publish = (threadId: ThreadId, entries: readonly ArtEntry[]) =>
    act(async () => registry.set(rpc.files(threadId), AsyncResult.success(entries)));
  const show = (kind: ArtEntry["kind"], threadId?: ThreadId, initialFile?: string) =>
    act(async () =>
      root.render(
        <RegistryContext value={registry}>
          <ArtLibrary
            kind={kind}
            threadId={threadId}
            initialFile={initialFile}
            api={api}
            projectName="Skyfall"
          />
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
  return { api, publish, show, press, button, pair, host, registry };
}

it("uses the same pinned preview in both directions and explains the incompatible R6 model", async ({
  onTestFinished,
}) => {
  const { api, publish, show, pair, host } = mount(onTestFinished);
  await publish(thread, [knight, slash, guard, classic]);
  await show("model", thread);
  await vi.waitFor(() => expect(viewer.replace, host.textContent ?? "").toHaveBeenCalled());
  expect(api.artPreview).toHaveBeenLastCalledWith(
    { threadId: thread, file: "knight", sha256: knight.sha256 },
    expect.any(AbortSignal),
  );
  await pair("slash");
  const paired = {
    threadId: thread,
    file: "slash",
    sha256: slash.sha256,
    model: "knight",
    modelSha256: knight.sha256,
  };
  expect(api.artPreview).toHaveBeenLastCalledWith(paired, expect.any(AbortSignal));

  await show("animation", thread);
  expect(host.querySelector<HTMLOptionElement>('option[value="classic"]')?.disabled).toBe(true);
  expect(host.querySelector('option[value="classic"]')?.textContent).toContain(
    "The clip requires R15. The model uses R6.",
  );
  expect(api.artPreview).toHaveBeenLastCalledWith(
    { threadId: thread, file: "slash", sha256: slash.sha256 },
    expect.any(AbortSignal),
  );
  await pair("knight");
  expect(api.artPreview).toHaveBeenLastCalledWith(paired, expect.any(AbortSignal));
  await pair("guard");
  expect(api.artPreview).toHaveBeenLastCalledWith(
    { ...paired, model: "guard", modelSha256: guard.sha256 },
    expect.any(AbortSignal),
  );
  expect(viewer.mount).toHaveBeenCalledTimes(1);
});

it("keeps the previous preview but requires a fresh render to accept a revised model", async ({
  onTestFinished,
}) => {
  const { api, publish, show, host, button, pair, press } = mount(onTestFinished);
  await publish(thread, [knight, slash]);
  await show("model", thread);
  await vi.waitFor(() => expect(button("Accept")?.disabled).toBe(false));
  await pair("slash");
  const reviewed = { ...knight, sha256: "e".repeat(64) };
  api.artPreview.mockRejectedValueOnce(new Error("Blender unavailable"));
  await publish(thread, [reviewed, slash]);
  await vi.waitFor(() => expect(host.textContent).toContain("Blender unavailable"));
  expect(host.textContent).toContain("Showing the last valid preview of Slash on Knight");
  expect(button("Accept")?.disabled).toBe(true);
  await press("Retry");
  await vi.waitFor(() => expect(button("Accept")?.disabled).toBe(false));
  expect(viewer.mount).toHaveBeenCalledTimes(1);

  api.uploadArt.mockRejectedValueOnce(new Error("Revision changed"));
  await press("Accept");
  expect(api.uploadArt).toHaveBeenLastCalledWith(
    {
      threadId: thread,
      file: "knight",
      sha256: reviewed.sha256,
      companion: { file: slash.file, sha256: slash.sha256 },
    },
    { type: "user", id: "42" },
    "",
    false,
  );
  expect(host.textContent).toContain("Revision changed");
});

it("shows a built draft but waits for submission before approval", async ({ onTestFinished }) => {
  const { publish, show, host, button } = mount(onTestFinished);
  await publish(thread, [{ ...knight, submitted: false }]);
  await show("model", thread);
  await vi.waitFor(() => expect(host.textContent).toContain("Draft awaiting submission"));
  expect(button("Accept")).toBeUndefined();
  await publish(thread, [knight]);
  await vi.waitFor(() => expect(button("Accept")?.disabled).toBe(false));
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

it("closes a destination dialog when its preview is invalidated", async ({ onTestFinished }) => {
  const { api, publish, show, press, button, registry } = mount(onTestFinished);
  api.creator.mockResolvedValue(null);
  await publish(thread, [slash]);
  await show("animation", thread);
  await vi.waitFor(() => expect(button("Accept")?.disabled).toBe(false));
  await press("Accept");
  expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  await act(async () =>
    registry.set(
      rpc.files(thread),
      AsyncResult.failureWithPrevious(Cause.fail(new Error("Worktree unavailable")), {
        previous: Option.some(AsyncResult.success([slash])),
      }),
    ),
  );
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(api.uploadArt).not.toHaveBeenCalled();
});
