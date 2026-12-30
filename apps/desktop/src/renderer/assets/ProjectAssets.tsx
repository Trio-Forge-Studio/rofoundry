import { useMessages } from "../i18n/runtime.ts";
import { Tabs } from "@base-ui/react/tabs";
import { creatorState } from "./creatorState.ts";
import { useAtomValue, useAtom } from "@effect/atom-react";
import { ThreadError } from "@rofoundry/contracts";
import type { Asset, Project, Thread, ThreadId } from "@rofoundry/contracts";
import { projectViews, type ProjectView } from "../projectViews.tsx";
import { catalogView } from "./catalogView.ts";
import { Anvil } from "../Anvil.tsx";
import { historyMode } from "../threadPreferences.ts";
import { ProjectMemory } from "../ProjectTools.tsx";
import {
  ArrowLeft,
  GitBranch,
  Plus,
  Clapperboard,
  Sparkles,
  Brain,
  Settings,
  Box,
  Boxes,
  Globe,
} from "../icons.tsx";
import { lazy, Suspense, type ReactNode, useState, useRef } from "react";
import { Select } from "../ui/select.tsx";
import { AssetDetail, Catalog } from "./Catalog.tsx";
import { CatalogEmpty } from "./CatalogEmpty.tsx";
import { Community } from "./Community.tsx";
import { Creator } from "./Creator.tsx";
import { emptyFilters, filterAssets, isPlayback } from "./catalogModel.ts";
import { useAssets } from "./useAssets.ts";
import { PauseButton, PauseError } from "../ProjectPause.tsx";
import "./catalog.css";

const StoryGallery = lazy(() => import("./StoryGallery.tsx"));
const StoryViewer = lazy(() => import("./StoryViewer.tsx"));
const VfxViewer = lazy(() => import("./vfx/VfxViewer.tsx"));
const ArtLibrary = lazy(() => import("./art/ArtLibrary.tsx"));

export function ProjectAssets({
  project,
  activeThread,
  threads,
  view,
  onView,
  settings,
  ask,
  onThread,
  agentTools,
}: {
  project: Project;
  activeThread: ThreadId | null | undefined;
  threads: readonly Thread[];
  view: ProjectView;
  onView: (view: ProjectView) => void;
  settings: () => void;
  ask: (text: string, thread?: Thread) => void;
  onThread: (id: ThreadId) => void;
  agentTools?: ReactNode;
}) {
  const t = useMessages();
  const api = useAssets(project.id);
  const [history, setHistory] = useAtom(historyMode(project.id));
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const pngInput = useRef<HTMLInputElement>(null);
  const sessions = useAtomValue(creatorState(project.id), (state) => state.sessions);
  const unsaved = Object.entries(sessions).filter(([, s]) => s?.kept.length);
  const [catalog, setCatalog] = useAtom(catalogView(project.id));
  const { filters, layout, selection, start, notice } = catalog;
  const community = selection && "community" in selection;
  const ui = !community && filters.kind === "ui";
  const playback = !community && isPlayback(filters.kind) ? filters.kind : null;
  const labels = playback === "vfx" ? t.assets.vfx : playback ? t.art : null;
  const worktreeView = ui || playback !== null;
  const matching = worktreeView ? [] : filterAssets(api.assets, filters);
  const awaitingReview = api.assets.filter(
    (asset) => asset.revisions[0].status === "review",
  ).length;
  const selected =
    selection && "id" in selection && api.assets.find((asset) => asset.id === selection.id);
  const preview = selection && "story" in selection ? selection : null;
  const available = threads.filter((thread) => !thread.paused);
  const checkout =
    available.find((thread) => thread.id === (catalog.worktree ?? activeThread)) ?? available[0];
  const initialFile =
    catalog.importedDocument &&
    catalog.importedDocument.threadId === checkout?.id &&
    catalog.importedDocument.kind === playback
      ? catalog.importedDocument.file
      : undefined;
  const viewer = { threadId: checkout?.id, initialFile };
  const owner = preview && threads.find((thread) => thread.id === preview.threadId);
  const creating = view === "assets" && start !== null;

  const section = view === "assets" && !creating && !selection ? playback : null;
  function library(kind: "all" | "models" | "model" | "animation" | "vfx") {
    if (section !== kind) {
      setCatalog((state) => ({
        ...state,
        filters: { ...emptyFilters, kind },
        selection: null,
        start: null,
        notice: "",
      }));
    }
    onView("assets");
  }

  function showCatalog(saved?: readonly Asset[]) {
    setCatalog((state) => ({
      ...state,
      selection: null,
      start: null,
      ...(saved?.length
        ? {
            filters: emptyFilters,
            notice: saved.length === 1 && saved[0] ? saved[0].name : saved.length,
          }
        : {}),
    }));
  }

  function create(asset?: Asset, resumeKind?: Asset["kind"]) {
    const kind =
      resumeKind ??
      asset?.kind ??
      (filters.kind === "all" || filters.kind === "ui" || isPlayback(filters.kind)
        ? "thumbnail"
        : filters.kind === "audio"
          ? "sound"
          : filters.kind);
    if (kind === "model") {
      ask(
        asset
          ? t.art.reviseModel(
              asset.name,
              asset.id,
              selection && "version" in selection && typeof selection.version === "number"
                ? selection.version
                : asset.revisions[0].version,
            )
          : t.art.createModel,
        checkout,
      );
      return;
    }
    setCatalog((state) => ({
      ...state,
      nonce: state.nonce + 1,
      start: { nonce: state.nonce + 1, kind, ...(asset ? { asset } : {}) },
      notice: "",
    }));
  }

  return (
    <Tabs.Root
      orientation="vertical"
      value={view}
      onValueChange={(next) => {
        const selectedView = projectViews.find(({ id }) => id === next);
        if (selectedView) onView(selectedView.id);
      }}
      className="m5-project-views"
    >
      <nav className="project-rail" aria-label={t.projects.projectViews}>
        <div className="rail-brand" title="Rofoundry">
          <Anvil dev={false} size={25} />
        </div>
        <Tabs.List
          className="m5-project-tabs"
          aria-label={t.projects.projectViews}
          activateOnFocus={false}
        >
          {projectViews.map(({ id, icon }) => (
            <Tabs.Tab
              key={id}
              value={id}
              title={t.projects.views[id].label}
              data-current={view === id && !section}
              onClick={() => {
                if (id === "assets" && playback) library("all");
              }}
            >
              {icon}
              <span>{t.projects.views[id].label}</span>
              {id === "assets" && awaitingReview > 0 && (
                <span
                  className="m5-catalog-review-count"
                  title={t.projects.reviewAssets(awaitingReview, t.tag)}
                >
                  {awaitingReview.toLocaleString(t.tag)}
                </span>
              )}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {(["models", "animation", "vfx"] as const).map((kind) => (
          <button
            key={kind}
            aria-pressed={section === kind}
            title={kind === "models" ? t.art.models : t.assets.filters[kind]}
            onClick={() => library(kind)}
          >
            {kind === "models" ? <Box /> : kind === "animation" ? <Clapperboard /> : <Sparkles />}
            <span>{kind === "models" ? t.art.models : t.assets.filters[kind]}</span>
          </button>
        ))}
        <button
          className="mt-auto"
          title={t.threads.memory}
          aria-label={t.threads.memory}
          onClick={() => setHistory("memory")}
        >
          <Brain />
          <span>{t.threads.shortMemory}</span>
        </button>
        <button title={t.workspace.settings} aria-label={t.workspace.settings} onClick={settings}>
          <Settings />
          <span>{t.workspace.settings}</span>
        </button>
      </nav>
      {history === "memory" && (
        <ProjectMemory projectId={project.id} threads={threads} dismiss={() => setHistory(null)} />
      )}
      <header className="m5-project-toolbar" data-view={view}>
        <div className="m5-project-toolbar-start">
          {view === "map" && <h1 className="view-title">{t.projects.gameMap}</h1>}
          {view === "assets" &&
            (creating || selected || preview || community ? (
              <button type="button" className="m5-catalog-button" onClick={() => showCatalog()}>
                <ArrowLeft size={15} /> {t.projects.catalog}
              </button>
            ) : (
              <span className="m5-catalog-heading">
                {ui ? (
                  t.projects.uiPreviews
                ) : playback ? (
                  playback === "models" ? (
                    t.art.models
                  ) : (
                    t.assets.filters[playback]
                  )
                ) : (
                  <>
                    {t.projects.catalog}{" "}
                    <span className="m5-catalog-count">
                      {matching.length.toLocaleString(t.tag)}
                    </span>
                  </>
                )}
              </span>
            ))}
        </div>
        {view === "agents" && agentTools}
        <div className="m5-project-toolbar-end">
          {section && (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => library(section === "models" ? "model" : "all")}
              >
                <Boxes size={15} />
                {t.projects.catalog}
              </button>
              <button
                type="button"
                className="icon"
                title={t.assets.community.collections.community}
                aria-label={t.assets.community.collections.community}
                onClick={() =>
                  setCatalog((state) => ({ ...state, selection: { community: true } }))
                }
              >
                <Globe size={16} />
              </button>
            </>
          )}
          <PauseButton project={project} compact />
          {view === "assets" && ui && owner && (
            <span
              className="flex min-w-0 items-center gap-1.5 text-xs text-muted"
              title={owner.branch}
            >
              <GitBranch size={14} className="shrink-0" />
              <span className="truncate">{owner.title}</span>
            </span>
          )}
          {view === "assets" && worktreeView && !preview && checkout && (
            <>
              <GitBranch size={14} className="shrink-0 text-muted" />
              <Select<ThreadId>
                variant="ghost"
                label={labels?.worktree ?? t.projects.storyWorktree}
                value={checkout.id}
                items={available.map(({ id, title }) => ({ value: id, label: title }))}
                onValueChange={(worktree) => setCatalog((state) => ({ ...state, worktree }))}
              />
            </>
          )}
          {view === "assets" && !creating && !worktreeView && !community && !selected && (
            <>
              <input
                hidden
                type="file"
                ref={pngInput}
                accept=".png,image/png"
                onChange={async (event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = "";
                  if (!chosen) return;
                  setImportError("");
                  setImporting(true);
                  try {
                    const item = await api.importImage(
                      chosen,
                      filters.kind === "icon"
                        ? "icon"
                        : filters.kind === "thumbnail"
                          ? "thumbnail"
                          : "image",
                      chosen.name
                        .replace(/\.png$/i, "")
                        .trim()
                        .slice(0, 96)
                        .trim() || "PNG",
                    );
                    showCatalog([item]);
                  } catch (error) {
                    setImportError(
                      error instanceof ThreadError && error.operation === "importImage"
                        ? t.workspace.pngHint
                        : error instanceof Error
                          ? error.message
                          : t.assets.operationFailed,
                    );
                  } finally {
                    setImporting(false);
                  }
                }}
              />
              <button
                type="button"
                className="secondary"
                title={t.workspace.pngHint}
                disabled={importing}
                onClick={() => pngInput.current?.click()}
              >
                {t.workspace.importPng}
              </button>
            </>
          )}
          {view === "assets" &&
            !creating &&
            (!worktreeView || playback === "models" || playback === "animation") &&
            !community && (
              <button
                type="button"
                className="primary"
                aria-label={t.projects.createAsset}
                title={t.projects.createAsset}
                onClick={() =>
                  playback === "animation"
                    ? ask(t.art.createAnimation, checkout)
                    : create(undefined, playback === "models" ? "model" : undefined)
                }
              >
                <Plus size={15} /> <span>{t.projects.createAsset}</span>
              </button>
            )}
        </div>
      </header>
      <PauseError project={project} />
      <Tabs.Panel
        value="assets"
        keepMounted
        // Base UI makes panels focusable, which rings the whole view.
        tabIndex={undefined}
        className="m5-assets-panel"
      >
        {!creating &&
          !selection &&
          unsaved.map(([key, s]) => {
            const sample = s?.kept[0];
            if (!sample) return null;
            const previous = api.assets.find(
              (asset) => key === asset.id + ":" + asset.revisions[0].version,
            );
            return (
              <button key={key} className="row px-4" onClick={() => create(previous, sample.kind)}>
                {t.workspace.resumeBatch} · {t.assets.kinds[sample.kind]} ({s?.kept.length})
              </button>
            );
          })}
        {!creating && !selection && importError && (
          <div role="alert" className="m5-catalog-error">
            {importError}
            <button onClick={() => setImportError("")}>{t.workspace.dismiss}</button>
          </div>
        )}
        {view === "assets" &&
          !creating &&
          (community ? (
            <Community
              key={project.id}
              api={api}
              projectName={project.name}
              worktreeTarget={
                checkout && {
                  current: checkout.id,
                  items: available.map(({ id, title }) => ({ value: id, label: title })),
                  open: (threadId, file, kind) =>
                    setCatalog((state) => ({
                      ...state,
                      selection: null,
                      notice: "",
                      worktree: threadId,
                      importedDocument: { threadId, file, kind },
                      filters: { ...emptyFilters, kind },
                    })),
                }
              }
              onImported={(id) =>
                setCatalog((state) => ({
                  ...state,
                  filters: emptyFilters,
                  notice: "",
                  selection: { id, version: null },
                }))
              }
            />
          ) : preview ? (
            <Suspense
              fallback={
                <p className="m5-catalog-empty" role="status">
                  {t.projects.openingStory}
                </p>
              }
            >
              <StoryViewer
                key={preview.threadId + preview.story}
                {...preview}
                onThread={onThread}
              />
            </Suspense>
          ) : selected ? (
            <AssetDetail
              key={selected.id}
              asset={selected}
              version={selection.version}
              project={project}
              api={api}
              onVersion={(version) =>
                setCatalog((state) => ({ ...state, selection: { id: selected.id, version } }))
              }
              onRevise={() => create(selected)}
              onThread={onThread}
            />
          ) : (
            <Catalog
              key={project.id}
              projectId={project.id}
              api={api}
              matching={matching}
              filters={filters}
              layout={layout}
              onFilters={(next) => setCatalog((state) => ({ ...state, filters: next }))}
              onLayout={(next) => setCatalog((state) => ({ ...state, layout: next }))}
              onOpen={(id) =>
                setCatalog((state) => ({ ...state, selection: { id, version: null } }))
              }
              onCommunity={() =>
                setCatalog((state) => ({ ...state, selection: { community: true } }))
              }
              notice={
                typeof notice === "number"
                  ? t.projects.savedAssets(notice, t.tag)
                  : notice && t.projects.savedAsset(notice)
              }
              onDismissNotice={() => setCatalog((state) => ({ ...state, notice: "" }))}
              viewer={
                <Suspense
                  fallback={
                    <p className="m5-catalog-empty" role="status">
                      {labels?.loading}
                    </p>
                  }
                >
                  {playback === "vfx" ? (
                    <VfxViewer key={checkout?.id ?? project.id} {...viewer} />
                  ) : (
                    playback && (
                      <ArtLibrary
                        key={project.id}
                        {...viewer}
                        kind={playback === "models" ? "model" : "animation"}
                        projectName={project.name}
                        api={api}
                      />
                    )
                  )}
                </Suspense>
              }
              stories={
                checkout ? (
                  <Suspense
                    fallback={
                      <p className="m5-catalog-empty" role="status">
                        {t.projects.loadingPreviews}
                      </p>
                    }
                  >
                    <StoryGallery
                      key={checkout.id}
                      threadId={checkout.id}
                      layout={layout}
                      query={filters.query}
                      onClear={() =>
                        setCatalog((state) => ({
                          ...state,
                          filters: { ...state.filters, query: "" },
                        }))
                      }
                      onOpen={(story) =>
                        setCatalog((state) => ({
                          ...state,
                          worktree: checkout.id,
                          selection: { threadId: checkout.id, story },
                        }))
                      }
                    />
                  </Suspense>
                ) : (
                  <CatalogEmpty kind="ui" />
                )
              }
            />
          ))}
        {catalog.nonce > 0 && (
          <div className="m5-creator-host" style={{ display: creating ? undefined : "none" }}>
            <Creator
              key={project.id}
              project={project}
              api={api}
              active={creating}
              start={start}
              onCatalog={showCatalog}
              onModel={() => create(undefined, "model")}
            />
          </div>
        )}
      </Tabs.Panel>
    </Tabs.Root>
  );
}
