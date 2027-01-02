import { useMessages } from "../i18n/runtime.ts";
import { Tabs } from "@base-ui/react/tabs";
import { creatorState } from "./creatorState.ts";
import { useAtomRefresh, useAtomValue, useAtom } from "@effect/atom-react";
import { isArtProblem, ThreadError } from "@rofoundry/contracts";
import type {
  ArtEntry,
  ArtRow,
  Asset,
  Project,
  Thread,
  ThreadId,
  VfxEntry,
} from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { projectViews, type ProjectView } from "../projectViews.tsx";
import { catalogView, type OpenedFile } from "./catalogView.ts";
import { Anvil } from "../Anvil.tsx";
import { ArrowLeft, ChevronLeft, ChevronRight, GitBranch, Plus, Settings } from "../icons.tsx";
import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { Button, IconButton } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Count } from "../ui/count.tsx";
import { Input } from "../ui/input.tsx";
import { RailButton, railButtonVariants } from "../ui/rail.tsx";
import { Row } from "../ui/row.tsx";
import { Select } from "../ui/select.tsx";
import { AssetDetail, Catalog } from "./Catalog.tsx";
import { CatalogEmpty } from "./CatalogEmpty.tsx";
import { EmptyState, Notice } from "./CatalogParts.tsx";
import { Community } from "./Community.tsx";
import { Creator } from "./Creator.tsx";
import { artList } from "./art/artList.ts";
import { usePolledResult } from "./art/usePolledResult.ts";
import { listSubjects } from "./art/subjects.ts";
import { vfxList } from "./vfx/vfxList.ts";
import { emptyFilters, filterAssets, filterEffects, filterModels } from "./catalogModel.ts";
import { message } from "./Review.tsx";
import { useAssets } from "./useAssets.ts";
import { PauseButton, PauseError } from "../ProjectPause.tsx";
import { UpdateButton } from "../UpdateButton.tsx";

const StoryGallery = lazy(() => import("./StoryGallery.tsx"));
const StoryViewer = lazy(() => import("./StoryViewer.tsx"));
const VfxViewer = lazy(() => import("./vfx/VfxViewer.tsx"));
const ModelViewer = lazy(() => import("./art/ModelViewer.tsx"));

const failure = (result: AsyncResult.AsyncResult<unknown, unknown>, fallback: string) =>
  AsyncResult.isFailure(result) ? message(Cause.squash(result.cause), fallback) : "";

export function ProjectAssets({
  project,
  activeThread,
  threads,
  view,
  onView,
  settings,
  ask,
  onThread,
}: {
  project: Project;
  activeThread: ThreadId | null | undefined;
  threads: readonly Thread[];
  view: ProjectView;
  onView: (view: ProjectView) => void;
  settings: () => void;
  /** `elsewhere` opens the prompt when it goes to another thread than the one it is about. */
  ask: (text: string, thread?: Thread, elsewhere?: string) => void;
  onThread: (id: ThreadId) => void;
}) {
  const t = useMessages();
  const api = useAssets(project.id);
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const pngInput = useRef<HTMLInputElement>(null);
  const sessions = useAtomValue(creatorState(project.id), (state) => state.sessions);
  const unsaved = Object.entries(sessions).filter(([, s]) => s?.kept.length);
  const [catalog, setCatalog] = useAtom(catalogView(project.id));
  const { filters, layout, selection, start, notice } = catalog;
  const community = selection && "community" in selection;
  const ui = !community && filters.kind === "ui";
  const matching = ui ? [] : filterAssets(api.assets, filters);
  const awaitingReview = api.assets.filter(
    (asset) => asset.revisions[0].status === "review",
  ).length;
  const selected =
    selection && "id" in selection && api.assets.find((asset) => asset.id === selection.id);
  const preview = selection && "story" in selection ? selection : null;
  const available = threads.filter((thread) => !thread.paused);
  const addressed = available.find((thread) => thread.id === (catalog.worktree ?? activeThread));
  const checkout = addressed ?? available[0];
  const opened = selection && "viewer" in selection ? selection : null;
  const source = preview ?? opened;
  const owner = source && threads.find((thread) => thread.id === source.threadId);
  const creating = view === "assets" && start !== null;

  // Agents make models and effects in the worktree. The catalog lists them next to the saved assets.
  function worktreeOf(viewer: OpenedFile["viewer"]) {
    if (view !== "assets" || creating) return undefined;
    if (opened) return opened.viewer === viewer ? owner?.id : undefined;
    return !selection && (filters.kind === "all" || filters.kind === viewer)
      ? checkout?.id
      : undefined;
  }
  const artThread = worktreeOf("model");
  const artSource = artList(artThread);
  const art = usePolledResult(artSource, artThread !== undefined);
  const refreshArt = useAtomRefresh(artSource);
  const artRows: readonly ArtRow[] = AsyncResult.getOrElse(art, () => []);
  const { own: models, presets } = listSubjects(
    artRows.filter((row): row is ArtEntry => !isArtProblem(row)),
  );
  const vfxThread = worktreeOf("vfx");
  const vfxSource = vfxList(vfxThread);
  const vfx = usePolledResult(vfxSource, vfxThread !== undefined);
  const refreshVfx = useAtomRefresh(vfxSource);
  const vfxRows: readonly VfxEntry[] = AsyncResult.getOrElse(vfx, () => []);
  const effects = vfxRows.filter((row) => "effect" in row);
  const count =
    matching.length + filterModels(models, filters).length + filterEffects(effects, filters).length;

  const subjects = [...models, ...presets];
  const subject =
    opened?.viewer === "model"
      ? (subjects.find(({ id }) => id === opened.file) ??
        subjects.find(({ clips }) => clips.some(({ file }) => file === opened.file)))
      : undefined;
  const entry =
    opened?.viewer === "vfx" ? vfxRows.find(({ file }) => file === opened.file) : undefined;
  const siblings =
    opened?.viewer === "model"
      ? subjects.map(({ id }) => id)
      : vfxRows.filter((row) => "effect" in row || row === entry).map(({ file }) => file);
  const position = siblings.indexOf(subject?.id ?? entry?.file ?? "");
  const listing = AsyncResult.isInitial(art) || AsyncResult.isInitial(vfx);
  const gone = opened !== null && view === "assets" && !creating && position < 0 && !listing;
  useEffect(() => {
    // The agent deleted or renamed the file.
    if (gone) setCatalog((state) => ({ ...state, selection: null }));
  }, [gone, setCatalog]);

  function openFile(file: OpenedFile) {
    setCatalog((state) => ({ ...state, notice: "", worktree: file.threadId, selection: file }));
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
    if (!asset && !resumeKind && filters.kind === "vfx") {
      ask(t.assets.vfx.create, addressed);
      return;
    }
    const kind =
      resumeKind ??
      asset?.kind ??
      (filters.kind === "all" || filters.kind === "ui" || filters.kind === "vfx"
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
        addressed,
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
      className="contents"
    >
      <nav
        data-slot="project-rail"
        className="fixed inset-y-0 left-0 flex w-(--rail-width) flex-col gap-1 overflow-y-auto bg-rail px-1 pt-2 pb-3 text-rail-ink scrollbar-none"
        aria-label={t.projects.projectViews}
        data-tooltip-side="right"
      >
        <div
          className="drag mx-auto mt-0.5 mb-2 grid h-9.5 w-10 flex-none place-items-center rounded-xl bg-action shadow-action [&_svg]:text-white"
          title="Rofoundry"
        >
          <Anvil dev={false} size={25} />
        </div>
        <Tabs.List
          data-slot="project-tabs"
          className="flex flex-col gap-1"
          aria-label={t.projects.projectViews}
          activateOnFocus={false}
        >
          {projectViews.map(({ id, Icon }) => (
            <Tabs.Tab
              key={id}
              value={id}
              title={t.projects.views[id].label}
              data-current={view === id}
              className={railButtonVariants()}
            >
              <Icon filled />
              <span className="compact:sr-only">{t.projects.views[id].label}</span>
              {id === "assets" && awaitingReview > 0 && (
                <Count
                  tone="action"
                  className="absolute top-1 right-1"
                  title={t.projects.reviewAssets(awaitingReview, t.tag)}
                >
                  {awaitingReview.toLocaleString(t.tag)}
                </Count>
              )}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <div className="mt-auto flex flex-col gap-1">
          <UpdateButton rail />
          <RailButton
            title={t.workspace.settings}
            aria-label={t.workspace.settings}
            onClick={settings}
          >
            <Settings filled />
            <span className="compact:sr-only">{t.workspace.settings}</span>
          </RailButton>
        </div>
      </nav>
      {view !== "agents" && (
        <header
          data-view={view}
          className={cn(
            "flex flex-none items-center gap-1.5 px-(--gap) max-[540px]:px-2",
            view === "game"
              ? "absolute top-2 right-[calc(clamp(304px,23vw,370px)+28px)] z-1 min-h-10 max-[870px]:right-3"
              : "min-h-13.5",
          )}
        >
          <div className="flex min-w-0 items-center empty:hidden">
            {view === "assets" &&
              (creating || selected || source || community ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => showCatalog()}>
                  <ArrowLeft size={15} /> {t.projects.catalog}
                </Button>
              ) : (
                <span className="ml-1 flex items-center gap-2 text-lg font-bold tracking-tight">
                  {ui ? (
                    t.projects.uiPreviews
                  ) : (
                    <>
                      {t.projects.catalog} <Count>{count.toLocaleString(t.tag)}</Count>
                    </>
                  )}
                </span>
              ))}
          </div>
          <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5">
            {opened && !creating && view === "assets" && position >= 0 && (
              <div className="flex items-center gap-1 text-xs text-muted tabular-nums">
                {([-1, 1] as const).map((step) => {
                  const label = step < 0 ? t.assets.previousFile : t.assets.nextFile;
                  const file = siblings.at((position + step) % siblings.length);
                  return (
                    <IconButton
                      key={step}
                      type="button"
                      className={step < 0 ? undefined : "order-last"}
                      title={label}
                      aria-label={label}
                      disabled={siblings.length < 2}
                      onClick={() => file && openFile({ ...opened, file })}
                    >
                      {step < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                    </IconButton>
                  );
                })}
                <span>
                  {(position + 1).toLocaleString(t.tag)} / {siblings.length.toLocaleString(t.tag)}
                </span>
              </div>
            )}
            <PauseButton project={project} />
            {view === "assets" && !creating && owner && (
              <span
                className="flex min-w-0 items-center gap-1.5 text-xs text-muted"
                title={owner.branch}
              >
                <GitBranch size={14} className="shrink-0" />
                <span className="truncate">{owner.title}</span>
              </span>
            )}
            {view === "assets" &&
              !creating &&
              !selection &&
              checkout &&
              (ui ||
                filters.kind === "all" ||
                filters.kind === "model" ||
                filters.kind === "vfx") && (
                <>
                  <GitBranch size={14} className="shrink-0 text-muted" />
                  <Select<ThreadId>
                    variant="ghost"
                    label={t.projects.worktree}
                    value={checkout.id}
                    items={available.map(({ id, title }) => ({ value: id, label: title }))}
                    onValueChange={(worktree) => setCatalog((state) => ({ ...state, worktree }))}
                  />
                </>
              )}
            {view === "assets" && !creating && !ui && filters.kind !== "vfx" && !selection && (
              <>
                <Input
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
                <Button
                  type="button"
                  title={t.workspace.pngHint}
                  disabled={importing}
                  onClick={() => pngInput.current?.click()}
                >
                  {t.workspace.importPng}
                </Button>
              </>
            )}
            {view === "assets" && !creating && !ui && !community && !source && (
              <Button
                type="button"
                variant="primary"
                aria-label={t.projects.createAsset}
                title={t.projects.createAsset}
                onClick={() => create()}
              >
                <Plus size={15} />{" "}
                <span className="max-[540px]:hidden">{t.projects.createAsset}</span>
              </Button>
            )}
          </div>
        </header>
      )}
      <PauseError project={project} />
      <Tabs.Panel
        value="assets"
        keepMounted
        // Base UI makes panels focusable, which rings the whole view.
        tabIndex={undefined}
        className="mx-(--gap) mb-(--gap) flex min-h-0 min-w-0 flex-1 flex-col gap-(--gap) bg-canvas"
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
              <Row key={key} onClick={() => create(previous, sample.kind)}>
                {t.workspace.resumeBatch} · {t.assets.kinds[sample.kind]} ({s?.kept.length})
              </Row>
            );
          })}
        {!creating && !selection && importError && (
          <Notice role="alert">
            {importError}
            <Button variant="link" size="inline" onClick={() => setImportError("")}>
              {t.workspace.dismiss}
            </Button>
          </Notice>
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
                  open: (threadId, file, kind) => {
                    const viewer = kind === "vfx" ? kind : "model";
                    setCatalog((state) => ({
                      ...state,
                      filters: { ...emptyFilters, kind: viewer },
                    }));
                    openFile({ threadId, viewer, file });
                  },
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
            <Suspense fallback={<EmptyState role="status">{t.projects.openingStory}</EmptyState>}>
              <StoryViewer
                key={preview.threadId + preview.story}
                {...preview}
                onThread={onThread}
              />
            </Suspense>
          ) : opened ? (
            <Suspense fallback={<EmptyState role="status">{t.art.preparing}</EmptyState>}>
              {owner && subject ? (
                <ModelViewer
                  key={owner.id}
                  threadId={owner.id}
                  subject={subject}
                  initialFile={opened.file}
                  listError={failure(art, t.art.loadFailed)}
                  refresh={refreshArt}
                  api={api}
                  ask={(text, file) => ask(text, owner, file && t.art.copyArt(file, owner.folder))}
                  onThread={onThread}
                />
              ) : entry ? (
                <VfxViewer
                  key={opened.threadId + entry.file}
                  entry={entry}
                  listError={failure(vfx, t.assets.vfx.loadFailed)}
                  refresh={refreshVfx}
                />
              ) : (
                <EmptyState role="status">{t.art.preparing}</EmptyState>
              )}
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
              art={{
                models,
                presets: artThread ? presets : [],
                unreadable: artRows.filter(isArtProblem),
                loading: AsyncResult.isInitial(art),
                error: failure(art, t.art.loadFailed),
                refresh: refreshArt,
                preview: ({ file, sha256 }, signal) =>
                  api.artPreview({ threadId: artThread!, file, sha256 }, signal),
                open: (file) => openFile({ threadId: artThread!, viewer: "model", file }),
              }}
              vfx={{
                effects,
                unreadable: vfxRows.filter((row) => "error" in row),
                loading: AsyncResult.isInitial(vfx),
                error: failure(vfx, t.assets.vfx.loadFailed),
                refresh: refreshVfx,
                open: (file) => openFile({ threadId: vfxThread!, viewer: "vfx", file }),
              }}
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
              stories={
                checkout ? (
                  <Suspense
                    fallback={<EmptyState role="status">{t.projects.loadingPreviews}</EmptyState>}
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
          <div className={creating ? "flex min-h-0 min-w-0 flex-1 flex-col bg-canvas" : "hidden"}>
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
