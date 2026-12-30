import {
  ProjectId,
  ThreadId,
  type Asset,
  type AssetRevision,
  type CommunityItem,
  type Project,
} from "@rofoundry/contracts";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AssetDetail, Catalog } from "./Catalog.tsx";
import { Community, CommunityDetail } from "./Community.tsx";
import { ProjectAssets } from "./ProjectAssets.tsx";
import { downloadName, emptyFilters, filterAssets, type CatalogFilters } from "./catalogModel.ts";
import { useAssets, type AssetsApi } from "./useAssets.ts";

vi.mock("./useAssets.ts", () => ({ useAssets: vi.fn() }));
vi.mock("../Dialogs.tsx", () => ({
  Modal: ({ children }: { children: ReactNode }) => children,
}));

const project: Project = {
  id: ProjectId.make(crypto.randomUUID()),
  name: "Test project",
  icon: { kind: "automatic" },
  defaultModel: null,
  defaultProvider: null,
  defaultEffort: null,
  paused: false,
  folder: "C:/test",
  createdAt: "2026-12-12T10:00:00Z",
};

function revision(values: Partial<AssetRevision> = {}): AssetRevision {
  return {
    id: crypto.randomUUID(),
    kind: "icon",
    name: "Jade gem",
    prompt: "Green gem",
    generator: "openai",
    model: "Gem preset",
    seed: 1,
    mime: "image/png",
    preview: "",
    sha256: "a".repeat(64),
    bytes: 42,
    createdAt: project.createdAt,
    version: 1,
    status: "draft",
    ...values,
  };
}

function asset(
  latest: AssetRevision,
  older: readonly AssetRevision[] = [],
  favorite = false,
): Asset {
  return {
    id: crypto.randomUUID(),
    kind: latest.kind,
    name: latest.name,
    revisions: [latest, ...older],
    favorite,
  };
}

function api(assets: readonly Asset[] = []): AssetsApi {
  return {
    assets,
    importImage: vi.fn(),
    rename: vi.fn(),
    loading: false,
    error: "",
    refresh: vi.fn(),
    generate: vi.fn(),
    save: vi.fn(),
    favorite: vi.fn(),
    accept: vi.fn(),
    uploadArt: vi.fn(),
    commentArt: vi.fn(),
    artPreview: vi.fn(),
    comment: vi.fn(),
    creator: vi.fn(),
    community: {
      browse: vi.fn(),
      file: vi.fn(),
      action: vi.fn(),
      add: vi.fn(),
      importWorktree: vi.fn(),
    },
    file: vi.fn(),
    upload: vi.fn(),
  };
}

function emptyCatalog(filters: CatalogFilters) {
  const data = api([asset(revision())]);
  return renderToStaticMarkup(
    <Catalog
      projectId={project.id}
      api={data}
      matching={filterAssets(data.assets, filters)}
      filters={filters}
      layout="grid"
      stories={null}
      onFilters={vi.fn()}
      onLayout={vi.fn()}
      onOpen={vi.fn()}
      onCommunity={vi.fn()}
      notice=""
      onDismissNotice={vi.fn()}
    />,
  );
}

it("only offers to clear filters when doing so would reveal assets in this category", () => {
  for (const query of ["", "gem"]) {
    const html = emptyCatalog({ ...emptyFilters, kind: "model", query });
    expect(html).toContain("No 3D models yet");
    expect(html).not.toContain("Clear filters");
  }
  for (const filter of [{ query: "missing" }, { status: "accepted" }] as const) {
    const html = emptyCatalog({ ...emptyFilters, kind: "icon", ...filter });
    expect(html).toContain("No matching assets");
    expect(html).toContain("Clear filters");
  }
});

it("keeps catalog order and applies kind and status filters when the search is blank", () => {
  const icon = asset(revision());
  const sound = asset(revision({ kind: "sound", status: "accepted" }));
  const data = [sound, icon];
  const blank = { ...emptyFilters, query: "  " };
  expect(filterAssets(data, blank)).toEqual([sound, icon]);
  expect(filterAssets(data, { ...blank, kind: "audio" })).toEqual([sound]);
  expect(filterAssets(data, { ...blank, status: "draft" })).toEqual([icon]);
});

it("combines case-insensitive search, the audio group, and filters against current revisions", () => {
  const music = asset(
    revision({ kind: "music", name: "Pier melody", status: "accepted", version: 2 }),
    [revision({ kind: "music", name: "Pier melody", status: "review" })],
    true,
  );
  const sound = asset(revision({ kind: "sound", name: "Pier bell", status: "review" }));
  const image = asset(revision({ kind: "image", name: "Pier illustration", status: "review" }));
  const data = [music, sound, image];
  const filters = { ...emptyFilters, kind: "audio", query: " PIER " } as const;
  expect(filterAssets(data, filters)).toEqual([music, sound]);
  expect(filterAssets(data, { ...filters, status: "review" })).toEqual([sound]);
  expect(filterAssets(data, { ...filters, status: "favorites" })).toEqual([music]);
});

it("renders the project tabs without a generation prompt before the first creation", () => {
  const data = asset(revision({ status: "review" }));
  vi.mocked(useAssets).mockReturnValue(api([data]));
  const props = {
    project,
    threads: [],
    activeThread: undefined,
    onView: vi.fn(),
    settings: vi.fn(),
    agentTools: <button aria-label="New thread" />,
    ask: vi.fn(),
    onThread: vi.fn(),
  };
  const agents = renderToStaticMarkup(<ProjectAssets {...props} view="agents" />);
  const assets = renderToStaticMarkup(<ProjectAssets {...props} view="assets" />);
  const map = renderToStaticMarkup(<ProjectAssets {...props} view="map" />);
  for (const html of [agents, map, assets]) {
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/My Game.*Threads.*Map.*Assets.*Models.*Animations.*VFX/s);
    expect(html).toContain("1 asset needs review");
    expect(html).not.toContain('aria-label="Generation prompt"');
  }
  expect(map).not.toContain('aria-label="New thread"');
  expect(map).not.toContain('aria-label="Create asset"');
  expect(agents).toContain('aria-label="New thread"');
  expect(agents).not.toContain('aria-label="Search catalog"');
  expect(assets).toContain('aria-label="Create asset"');
  expect(assets).toContain('aria-label="Search catalog"');
  expect(assets).toContain('aria-label="Community"');
  expect(assets).toMatch(/aria-label="Asset type".*Thumbnails.*UI<\/button>.*Icons<\/button>/s);
  expect(assets).toContain("Needs review");
});

it("keeps a community draft local without offering to regenerate it", () => {
  const html = detail(asset(revision({ generator: "community", model: "" })), null);
  expect(html).toContain("Community");
  expect(html).toContain("Accept v1");
  expect(html).not.toContain("community reuse");
  expect(html).not.toContain("Revise");
  expect(html).not.toContain("Created by you");
});

it("offers community collections without exposing review or loading media up front", () => {
  const service = api();
  const html = renderToStaticMarkup(
    <Community api={service} projectName={project.name} onImported={vi.fn()} />,
  );
  expect(html).toContain("My contributions");
  expect(html).toContain("Favorites");
  expect(html).toContain("Search names and tags");
  expect(html).toContain("Loading assets");
  expect(html).not.toContain("Review");
  expect(service.community.file).not.toHaveBeenCalled();
});

function communityDetail(fields: Partial<CommunityItem>, review = false, service = api()) {
  const item: CommunityItem = {
    id: crypto.randomUUID(),
    kind: "icon",
    name: "Jade gem",
    tags: "green",
    mime: "image/png",
    bytes: 42,
    sha256: "a".repeat(64),
    createdAt: project.createdAt,
    status: "approved",
    mine: false,
    favorite: false,
    reported: false,
    uses: 1,
    ...fields,
  };
  return renderToStaticMarkup(
    <CommunityDetail
      api={service}
      projectName={project.name}
      item={item}
      review={review}
      onImported={vi.fn()}
      close={vi.fn()}
      refresh={vi.fn()}
      preview={null}
    />,
  );
}

it("routes Community GLB animations to a worktree and models to the project catalog", () => {
  const mime = "model/gltf-binary";
  const animation = communityDetail({ kind: "animation", mime, name: "Slash" });
  expect(animation).toContain("Animation · GLB");
  expect(animation).toContain("Add to worktree");
  expect(animation).toContain("Create a thread to load art");

  const model = communityDetail({ kind: "model", mime, name: "Knight" });
  expect(model).toContain("3D model · GLB");
  expect(model).toContain("Add to project");
});

it("preserves the script warning for existing project RBXM files", () => {
  const fields = {
    kind: "model",
    mime: "application/x-roblox-model",
    nativeVfx: { module: "RainFX", preset: "P001" },
  } as const;
  const saved = revision({ ...fields, generator: "community", status: "accepted" });
  const html = detail(asset(saved), null);
  expect(html).toContain("RainFX.rbxm");
  expect(html).toContain("P001");
  expect(html).toContain("can contain scripts");
  expect(html).not.toContain("FBX");
  expect(html).not.toContain("<canvas");
  expect(downloadName(saved, saved.mime)).toBe("RainFX.rbxm");
});

it("shows import and reporting for public assets and withdrawal for active contributions", () => {
  const publicItem = communityDetail({});
  expect(publicItem).toContain("Add to project");
  expect(publicItem).toContain("Report");
  expect(publicItem).toContain("Add favorite");
  expect(publicItem).not.toContain("Withdraw");
  expect(communityDetail({ reported: true })).toContain("Reported");
  expect(communityDetail({ mine: true })).toContain("Withdraw");
  expect(communityDetail({ mine: true, status: "pending" })).not.toContain("Add to project");
  expect(communityDetail({ mine: true, status: "withdrawn" })).not.toContain(">Withdraw<");
  const id = crypto.randomUUID();
  expect(
    communityDetail(
      { id },
      false,
      api([asset(revision({ generator: "community", communityId: id }))]),
    ),
  ).toContain("Open in project");
});

it("requires a rights check to approve or clear reports and prevents self-review", () => {
  const pending = communityDetail({ status: "pending" }, true);
  expect(pending).toContain("Public name");
  expect(pending).toContain("Tags");
  expect(pending).toContain("right to reuse");
  expect(pending).toMatch(/disabled="">Approve<\/button>/);
  expect(pending).toContain("Reject");
  const reported = communityDetail({ reported: true }, true);
  expect(reported).toContain("Clear reports");
  expect(reported).toContain("Reject");
  const own = communityDetail({ status: "pending", mine: true }, true);
  expect(own).not.toContain("Approve");
  expect(own).not.toContain("Reject");
  expect(own).toContain("Another reviewer");
});

function detail(item: Asset, version: number | null, service = api()) {
  return renderToStaticMarkup(
    <AssetDetail
      asset={item}
      version={version}
      project={project}
      api={service}
      onVersion={vi.fn()}
      onRevise={vi.fn()}
      onThread={vi.fn()}
    />,
  );
}

it("inspects historical provenance and only offers acceptance on the current revision", () => {
  const current = revision({ version: 2, status: "review" });
  const previous = revision({ prompt: "Old prompt", threadId: ThreadId.make(crypto.randomUUID()) });
  const item = asset(current, [previous]);
  const latest = detail(item, null);
  const history = detail(item, 1);
  expect(latest).toContain("Accept v2");
  expect(latest).toContain("community reuse");
  expect(detail(asset(revision({ kind: "thumbnail" })), null)).not.toContain("community reuse");
  expect(latest).not.toContain("Upload to Roblox");
  expect(history).toContain("Old prompt");
  expect(history).toContain("Open source thread");
  expect(history).toContain("Latest");
  expect(history).not.toContain("Accept v1");
  expect(history).toContain("Download");
});

it("offers Roblox upload only for accepted supported formats and renders the player for a selected audio revision", () => {
  const service = api();
  const wave = detail(
    asset(revision({ kind: "sound", mime: "audio/wav", status: "accepted" })),
    null,
    service,
  );
  expect(wave).toContain('aria-label="Audio preview"');
  expect(wave).not.toContain("<audio controls");
  expect(wave).toContain("Roblox uploads require an MP3 file");
  expect(wave).not.toContain("Upload to Roblox");
  expect(service.file).not.toHaveBeenCalled();
  expect(detail(asset(revision({ status: "accepted" })), null)).toContain("Upload to Roblox");
  expect(detail(asset(revision({ status: "uploaded", robloxId: "12345" })), null)).toContain(
    "12345",
  );
});

it("offers a comment only on the current version of an asset that a thread made", () => {
  const made = { threadId: ThreadId.make(crypto.randomUUID()), status: "review" } as const;
  const item = asset(revision({ ...made, version: 2 }), [revision(made)]);
  expect(detail(item, null)).toContain("Comment for the agent");
  expect(detail(item, 1)).not.toContain("Comment for the agent");
  expect(detail(asset(revision()), null)).not.toContain("Comment for the agent");
});

it("uses the chosen revision and downloaded MIME in a filesystem-safe name", () => {
  expect(downloadName(revision({ version: 2, name: "Gems/Shop:Rare" }), "model/gltf-binary")).toBe(
    "Gems_Shop_Rare - v2.glb",
  );
});

it("opens the selected 3D revision in the orbit viewer without loading the whole catalog", () => {
  const service = api();
  const current = revision({ kind: "model", mime: "model/gltf-binary", version: 2, name: "Rock" });
  const previous = revision({ kind: "model", mime: "model/fbx", name: "Boulder" });
  const html = detail(asset(current, [previous]), 1, service);
  expect(html).toContain('aria-label="3D preview"');
  expect(html).toContain("Rotate Boulder with the arrow keys");
  expect(html).not.toContain("Rotate Rock");
  expect(service.file).not.toHaveBeenCalled();
});
