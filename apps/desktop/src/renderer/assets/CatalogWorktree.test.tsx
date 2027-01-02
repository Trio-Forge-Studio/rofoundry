/** @vitest-environment happy-dom */
import { RegistryContext } from "@effect/atom-react";
import {
  exampleVfx,
  ProjectId,
  ThreadId,
  type ArtEntry,
  type ArtRow,
  type Project,
  type Thread,
  type VfxEntry,
} from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ProjectAssets } from "./ProjectAssets.tsx";
import { testAssetsApi } from "./testAssetsApi.ts";

const worktree = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  const list = <A,>() =>
    Atom.make<AsyncResult.AsyncResult<readonly A[], Error>>(Result.initial()).pipe(Atom.keepAlive);
  const none = Atom.make(Result.success([]));
  return { art: list<ArtRow>(), vfx: list<VfxEntry>(), none };
});
vi.mock("./art/artList.ts", () => ({
  artList: (id?: string) => (id ? worktree.art : worktree.none),
}));
vi.mock("./vfx/vfxList.ts", () => ({
  vfxList: (id?: string) => (id ? worktree.vfx : worktree.none),
}));
vi.mock("./art/useArtThumbnail.ts", () => ({ useArtThumbnail: () => undefined }));
vi.mock("./art/ModelViewer.tsx", () => ({
  default: ({ subject }: { subject: { name: string } }) => <p>Stage: {subject.name}</p>,
}));
vi.mock("./vfx/VfxViewer.tsx", () => ({
  default: ({ entry }: { entry: VfxEntry }) => <p>Effect stage: {entry.file}</p>,
}));
vi.mock("./useAssets.ts", () => ({ useAssets: () => testAssetsApi() }));
vi.mock("../UpdateButton.tsx", () => ({ UpdateButton: () => null }));
vi.mock("../ProjectPause.tsx", () => ({ PauseButton: () => null, PauseError: () => null }));

const createdAt = "2027-01-01T00:00:00.000Z";
const project: Project = {
  id: ProjectId.make(crypto.randomUUID()),
  name: "Chess",
  icon: { kind: "automatic" },
  defaultModel: null,
  defaultProvider: null,
  defaultEffort: null,
  game: null,
  paused: false,
  folder: "C:/chess",
  createdAt,
};
const thread: Thread = {
  id: ThreadId.make(crypto.randomUUID()),
  projectId: project.id,
  title: "Prototype",
  provider: "codex",
  defaultModel: null,
  folder: "C:\\Chess",
  branch: "prototype",
  baseCommit: "a".repeat(40),
  createdAt,
};
const rook: ArtEntry = {
  file: "tour",
  name: "Tour",
  kind: "model",
  rig: "Static",
  joints: [],
  duration: 0,
  loop: false,
  sha256: "a".repeat(64),
};
const spin: ArtEntry = { ...rook, file: "spin", name: "Spin", kind: "animation" };

const flare: VfxEntry = { file: "flare.vfx.json", effect: { ...exampleVfx, name: "Flare" } };

async function open(clean: (callback: () => void) => void) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  const registry = AtomRegistry.make();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  clean(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const ask = vi.fn();
  await act(async () =>
    root.render(
      <RegistryContext value={registry}>
        <ProjectAssets
          project={project}
          activeThread={thread.id}
          threads={[thread]}
          view="assets"
          onView={vi.fn()}
          settings={vi.fn()}
          ask={ask}
          onThread={vi.fn()}
        />
      </RegistryContext>,
    ),
  );
  return {
    ask,
    host,
    header: () => host.querySelector("header")?.textContent,
    press: (name: string) =>
      act(async () =>
        [...host.querySelectorAll("button")]
          .find((item) => (item.getAttribute("aria-label") ?? item.textContent?.trim()) === name)!
          .click(),
      ),
    art: (result: AsyncResult.AsyncResult<readonly ArtRow[], Error>) =>
      act(async () => registry.set(worktree.art, result)),
    vfx: (result: AsyncResult.AsyncResult<readonly VfxEntry[], Error>) =>
      act(async () => registry.set(worktree.vfx, result)),
  };
}

it("lists the models and effects of the worktree with the other assets", async ({
  onTestFinished,
}) => {
  const { ask, host, header, press, art, vfx } = await open(onTestFinished);
  expect(host.textContent).not.toContain("No assets yet");
  await art(AsyncResult.success([rook, spin, { file: "broken", error: "Invalid manifest" }]));
  await vfx(AsyncResult.success([flare]));
  expect(header()).toContain("Catalog 2");
  expect(host.textContent).toContain("Cannot read broken");
  expect(host.textContent).not.toContain("Spin");
  // The characters are not assets of the project.
  expect(host.textContent).not.toContain("R15");

  await press("3D");
  expect(header()).toContain("Catalog 1");
  expect(host.textContent).toContain("Tour");
  expect(host.textContent).toContain("R15");
  expect(host.textContent).not.toContain("Flare");
  await press("VFX");
  expect(header()).toContain("Catalog 1");
  expect(host.textContent).toContain("Flare");
  expect(host.textContent).not.toContain("Tour");
  await press("Create asset");
  expect(ask).toHaveBeenCalledWith(expect.stringContaining("vfx_validate"), thread);
  await press("Icons");
  expect(host.textContent).toContain("No icons yet");
});

it("opens a card in its viewer, walks through the others and returns to the same cards", async ({
  onTestFinished,
}) => {
  const { host, header, press, art, vfx } = await open(onTestFinished);
  await art(AsyncResult.success([rook]));
  await vfx(AsyncResult.success([flare]));
  await press("3D");
  await press("Open Tour");
  await vi.waitFor(() => expect(host.textContent).toContain("Stage: Tour"));
  expect(header()).toContain("1 / 3");
  await press("Previous");
  expect(host.textContent).toContain("Stage: R15");
  await press("Next");
  expect(host.textContent).toContain("Stage: Tour");
  await press("Catalog");
  expect(host.textContent).toContain("Characters");

  await press("VFX");
  await press("Open Flare");
  await vi.waitFor(() => expect(host.textContent).toContain("Effect stage: flare.vfx.json"));
  await vfx(AsyncResult.success([{ file: "flare.vfx.json", error: "Unexpected token" }]));
  expect(host.textContent).toContain("Effect stage: flare.vfx.json");
  // The agent deleted it.
  await vfx(AsyncResult.success([]));
  expect(host.textContent).toContain("No VFX yet");
});

it("says why a worktree cannot be read instead of calling it empty", async ({ onTestFinished }) => {
  const { host, press, art, vfx } = await open(onTestFinished);
  await art(AsyncResult.success([]));
  await vfx(AsyncResult.success([]));
  expect(host.textContent).toContain("No assets yet");
  await press("3D");
  expect(host.textContent).toContain("No 3D models yet");
  await art(AsyncResult.fail(new Error("Folder missing")));
  expect(host.textContent).toContain("Models unavailable");
  expect(host.textContent).not.toContain("No 3D models yet");
  await press("VFX");
  await vfx(AsyncResult.fail(new Error("Folder missing")));
  expect(host.textContent).toContain("Effects unavailable");
  expect(host.textContent).not.toContain("No VFX yet");
});
