// @vitest-environment happy-dom
import { ProjectId, ThreadId, type Asset, type AssetRevision } from "@rofoundry/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AssetDetail } from "./Catalog.tsx";
import type { AssetsApi } from "./useAssets.ts";

const id = crypto.randomUUID();
const revision = (version: number): AssetRevision => ({
  id: `${id}-${version}`,
  kind: "icon",
  name: "Gem",
  prompt: "Green gem",
  generator: "openai",
  model: "Gem preset",
  seed: 1,
  mime: "image/png",
  preview: "data:image/png;base64,",
  sha256: String(version).repeat(64),
  bytes: 42,
  createdAt: "2026-12-21T10:00:00Z",
  version,
  status: "review",
  threadId: ThreadId.make(id),
});

it("keeps the version on screen when an agent adds one, until the creator opens it", async ({
  onTestFinished,
}) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  onTestFinished(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const api: AssetsApi = {
    assets: [],
    loading: false,
    error: "",
    refresh: vi.fn(),
    importImage: vi.fn(),
    rename: vi.fn(),
    generate: vi.fn(),
    save: vi.fn(),
    favorite: vi.fn(),
    accept: vi.fn(),
    comment: vi.fn(),
    creator: vi.fn<AssetsApi["creator"]>(async () => ({ type: "user", id: "42" })),
    community: {
      browse: vi.fn(),
      file: vi.fn(),
      action: vi.fn(),
      add: vi.fn(),
      importWorktree: vi.fn(),
    },
    file: vi.fn<AssetsApi["file"]>(() => new Promise(() => {})),
    upload: vi.fn(),
    uploadArt: vi.fn(),
    commentArt: vi.fn(),
    artPreview: vi.fn(),
  };
  const show = (revisions: Asset["revisions"]) =>
    act(async () =>
      root.render(
        <AssetDetail
          asset={{ id, name: "Gem", kind: "icon", favorite: false, revisions }}
          version={null}
          project={{
            id: ProjectId.make(id),
            name: "Skyfall",
            icon: { kind: "automatic" },
            defaultModel: null,
            defaultProvider: null,
            defaultEffort: null,
            paused: false,
            folder: "C:/test",
            createdAt: "2026-12-21T10:00:00Z",
          }}
          api={api}
          onVersion={vi.fn()}
          onRevise={vi.fn()}
          onThread={vi.fn()}
        />,
      ),
    );
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find(({ textContent }) => textContent.trim() === label);
  await show([revision(1)]);
  expect(button("Accept v1")).toBeDefined();
  await show([revision(2), revision(1)]);
  expect(button("Accept v1")).toBeUndefined();
  expect(button("Accept v2")).toBeUndefined();
  await act(async () => button("v2")!.click());
  expect(button("Accept v2")).toBeDefined();
});
