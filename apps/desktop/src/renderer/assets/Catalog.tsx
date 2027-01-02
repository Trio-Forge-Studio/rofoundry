import { useMessages } from "../i18n/runtime.ts";
import { Menu } from "@base-ui/react/menu";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { canContribute, rbxmMime } from "@rofoundry/contracts";
import { contributionsDisabled } from "./contributions.ts";
import type { Asset, AssetRevision, Project, ProjectId, ThreadId, Vfx } from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  Download,
  Globe,
  LayoutGrid,
  List,
  MessagesSquare,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Upload,
  X,
} from "../icons.tsx";
import { Button, IconButton, iconButtonVariants } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Input, SearchField } from "../ui/input.tsx";
import { menuItemVariants, popupVariants } from "../ui/menu.tsx";
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  downloadName,
  downloadFile,
  emptyFilters,
  filterAssets,
  filterEffects,
  filterModels,
  formats,
  kindIcons,
  robloxFormatSupported,
  typeFilters,
  type CatalogFilters,
  type Effect,
  type StatusFilter,
} from "./catalogModel.ts";
import {
  Card,
  CardButton,
  CardFormat,
  CardMeta,
  CardTitle,
  CatalogBar,
  CatalogScroll,
  Cover,
  CoverImage,
  EmptyState,
  Gallery,
  Notice,
  RevisionFrame,
} from "./CatalogParts.tsx";
import { CatalogEmpty } from "./CatalogEmpty.tsx";
import type { AssetsApi } from "./useAssets.ts";
import { AudioPlayer } from "./AudioPlayer.tsx";
import { NativeVfxInfo } from "./NativeVfxInfo.tsx";
import { ModelPreview } from "./ModelPreview.tsx";
import { AssetThumbnail } from "./AssetThumbnail.tsx";
import { StageNotice } from "./art/StageNotice.tsx";
import { isMannequin, type Subject } from "./art/subjects.ts";
import { useArtThumbnail } from "./art/useArtThumbnail.ts";
import { OriginalImage } from "./OriginalImage.tsx";
import {
  CommentForm,
  Destination,
  message,
  type SendUpload,
  UploadDialog,
  useCreator,
  useUpload,
} from "./Review.tsx";

const catalogScroll = Atom.family((_id: ProjectId) => Atom.make(0).pipe(Atom.keepAlive));

function RevisionStatus({
  status,
  label,
}: {
  status: AssetRevision["status"];
  /** Replaces the name of the status. */
  label?: string;
}) {
  const t = useMessages();
  return (
    <span
      data-status={status}
      className="inline-flex items-center gap-1.5 text-2xs whitespace-nowrap text-muted before:size-1.5 before:rounded-full before:bg-current data-[status=accepted]:text-accent data-[status=review]:text-warning data-[status=uploaded]:text-success"
    >
      {label ?? t.assets.statuses[status]}
    </span>
  );
}

function Preview({ revision, file }: { revision: AssetRevision; file: AssetsApi["file"] }) {
  const Icon = kindIcons[revision.kind];
  if (revision.preview.startsWith("data:image/png;base64,"))
    return <CoverImage alt="" src={revision.preview} loading="lazy" />;
  const fallback = <Icon className="size-7.5" aria-hidden="true" />;
  if (revision.mime === "model/fbx" || revision.mime === "model/gltf-binary")
    return (
      <AssetThumbnail
        key={revision.id}
        asset={revision}
        file={file}
        fallback={fallback}
        className="absolute inset-0"
      />
    );
  return fallback;
}

/** What agents made in the worktree of a thread, next to the saved assets. */
type WorktreeSource = {
  /** Files that nobody can read. The others stay available. */
  unreadable: readonly { file: string; error: string }[];
  loading: boolean;
  error: string;
  refresh: () => void;
  open: (file: string) => void;
};
export type WorktreeModels = WorktreeSource & {
  models: readonly Subject[];
  /** The characters that every project can animate. */
  presets: readonly Subject[];
  preview: (body: Subject["body"], signal: AbortSignal) => Promise<string>;
};
export type WorktreeEffects = WorktreeSource & { effects: readonly Effect[] };

function ModelCard({ model, art }: { model: Subject; art: WorktreeModels }) {
  const t = useMessages();
  const { id, name, body, clips } = model;
  const image = useArtThumbnail(body, (signal) => art.preview(body, signal));
  const Icon = kindIcons.model;
  const preset = isMannequin(id);
  const roblox = (model.model ?? clips.find(({ file }) => file === id))?.roblox;
  return (
    <Card>
      <CardButton onClick={() => art.open(id)} aria-label={t.assets.open(name)}>
        <Cover kind="model">
          {image ? (
            <CoverImage alt="" src={image} />
          ) : (
            <Icon className="size-7.5" aria-hidden="true" />
          )}
        </Cover>
        <CardTitle>
          <Icon size={13} />
          <span className="truncate" title={name}>
            {name}
          </span>
        </CardTitle>
        <CardMeta>
          {!preset && (
            <RevisionStatus
              status={roblox?.current ? "uploaded" : "draft"}
              label={t.art.status[roblox ? (roblox.current ? "current" : "changed") : "new"]}
            />
          )}
          {(preset || clips.length > 0) && <span>{t.art.clips(clips.length)}</span>}
        </CardMeta>
      </CardButton>
    </Card>
  );
}

function EffectCard({ effect, open }: { effect: Vfx; open: () => void }) {
  const t = useMessages();
  const Icon = kindIcons.vfx;
  return (
    <Card>
      <CardButton onClick={open} aria-label={t.assets.open(effect.name)}>
        <Cover kind="vfx">
          <AssetThumbnail
            effect={effect}
            fallback={<Icon className="size-7.5" aria-hidden="true" />}
            className="absolute inset-0"
          />
        </Cover>
        <CardTitle>
          <Icon size={13} />
          <span className="truncate" title={effect.name}>
            {effect.name}
          </span>
        </CardTitle>
        <CardMeta>
          {t.assets.vfx.seconds(
            effect.duration.toLocaleString(t.tag, { maximumFractionDigits: 1 }),
          )}
        </CardMeta>
      </CardButton>
    </Card>
  );
}

function Favorite({
  asset,
  api,
  onError,
}: {
  asset: Asset;
  api: AssetsApi;
  onError: (error: string) => void;
}) {
  const t = useMessages();
  const [pending, setPending] = useState(false);
  const label = t.assets.favorite(asset.name, asset.favorite);
  async function toggle() {
    setPending(true);
    onError("");
    try {
      await api.favorite(asset.id, !asset.favorite);
    } catch (error) {
      onError(message(error, t.assets.operationFailed));
    } finally {
      setPending(false);
    }
  }
  return (
    <IconButton
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={asset.favorite}
      disabled={pending}
      onClick={() => void toggle()}
    >
      <Star size={15} filled={asset.favorite} />
    </IconButton>
  );
}

function StatusMenu({
  status,
  onStatus,
}: {
  status: StatusFilter;
  onStatus: (status: StatusFilter) => void;
}) {
  const t = useMessages();
  return (
    <Menu.Root>
      <Menu.Trigger
        className={cn(
          iconButtonVariants(),
          "data-[filtered=true]:bg-ember/17 data-[filtered=true]:text-ink",
        )}
        data-filtered={status !== "all"}
        aria-label={t.assets.filterStatus}
        title={t.assets.filterStatus}
      >
        <SlidersHorizontal size={15} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={5} className="z-20">
          <Menu.Popup className={popupVariants()}>
            <Menu.RadioGroup value={status} onValueChange={onStatus}>
              {Object.entries(t.assets.statuses).map(([value, label]) => (
                <Menu.RadioItem
                  key={value}
                  value={value}
                  closeOnClick
                  className={cn(
                    menuItemVariants(),
                    "justify-between gap-3 aria-checked:bg-selection aria-checked:text-selection-ink",
                  )}
                >
                  {label}
                  <Menu.RadioItemIndicator>
                    <Check size={14} />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function Catalog({
  stories,
  projectId,
  api,
  art,
  vfx,
  matching,
  filters,
  layout,
  onFilters,
  onLayout,
  onOpen,
  onCommunity,
  notice,
  onDismissNotice,
}: {
  stories: ReactNode;
  projectId: ProjectId;
  api: AssetsApi;
  art: WorktreeModels;
  vfx: WorktreeEffects;
  matching: readonly Asset[];
  filters: CatalogFilters;
  layout: "grid" | "list";
  onFilters: (filters: CatalogFilters) => void;
  onLayout: (layout: "grid" | "list") => void;
  onOpen: (id: string) => void;
  onCommunity: () => void;
  notice: string;
  onDismissNotice: () => void;
}) {
  const t = useMessages();
  const registry = useContext(RegistryContext);
  const scroll = catalogScroll(projectId);
  const scroller = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");

  const loading = api.loading || art.loading || vfx.loading;
  useLayoutEffect(() => {
    if (scroller.current && !loading) scroller.current.scrollTop = registry.get(scroll);
  }, [loading, registry, scroll]);

  function filter(next: CatalogFilters) {
    registry.set(scroll, 0);
    if (scroller.current) scroller.current.scrollTop = 0;
    onFilters(next);
  }

  const category = { ...emptyFilters, kind: filters.kind };
  const models = filterModels(art.models, filters);
  const effects = filterEffects(vfx.effects, filters);
  const presets = filters.kind === "model" ? filterModels(art.presets, filters) : [];
  const empty = matching.length === 0 && models.length === 0 && effects.length === 0;
  const unreadable = [...art.unreadable, ...vfx.unreadable];
  const filteredOut =
    empty &&
    (filters.status !== "all" || filters.query.trim() !== "") &&
    (filterAssets(api.assets, category).length > 0 ||
      filterModels(art.models, category).length > 0 ||
      filterEffects(vfx.effects, category).length > 0);
  const bar = (
    <CatalogBar>
      <div
        className="flex min-w-0 flex-wrap items-center gap-1"
        role="group"
        aria-label={t.assets.assetType}
      >
        {typeFilters.map(({ value, Icon }) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            key={value}
            aria-pressed={filters.kind === value}
            onClick={() => filter({ ...filters, kind: value })}
          >
            <Icon size={15} /> {t.assets.filters[value]}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1 max-[720px]:ml-auto">
        <Button
          type="button"
          variant="tinted"
          size="sm"
          className="mr-1"
          aria-label={t.assets.community.collections.community}
          onClick={onCommunity}
        >
          <Globe size={15} /> {t.assets.community.collections.community}
        </Button>
        <SearchField
          className="w-[clamp(120px,17vw,208px)]"
          aria-label={t.assets.searchCatalog}
          placeholder={t.assets.search}
          value={filters.query}
          onChange={(event) => filter({ ...filters, query: event.target.value })}
        />
        {filters.kind !== "ui" && (
          <StatusMenu
            status={filters.status}
            onStatus={(status) => filter({ ...filters, status })}
          />
        )}
        <div className="flex items-center gap-1" role="group" aria-label={t.assets.layout}>
          <IconButton
            type="button"
            aria-label={t.assets.grid}
            title={t.assets.grid}
            aria-pressed={layout === "grid"}
            onClick={() => onLayout("grid")}
          >
            <LayoutGrid size={15} />
          </IconButton>
          <IconButton
            type="button"
            aria-label={t.assets.list}
            title={t.assets.list}
            aria-pressed={layout === "list"}
            onClick={() => onLayout("list")}
          >
            <List size={15} />
          </IconButton>
        </div>
      </div>
    </CatalogBar>
  );
  if (filters.kind === "ui")
    return (
      <>
        {bar}
        {stories}
      </>
    );
  return (
    <>
      {bar}
      <CatalogScroll
        aria-busy={loading}
        ref={scroller}
        onScroll={(event) => registry.set(scroll, event.currentTarget.scrollTop)}
      >
        {notice && (
          <Notice tone="success">
            <span role="status" className="inline-flex items-center gap-2">
              <CircleCheck size={15} /> {notice}
            </span>
            <IconButton type="button" aria-label={t.assets.dismiss} onClick={onDismissNotice}>
              <X size={14} />
            </IconButton>
          </Notice>
        )}
        {api.error && (
          <Notice>
            <p role="alert">{api.error}</p>
            <Button type="button" onClick={api.refresh}>
              {t.assets.retry}
            </Button>
          </Notice>
        )}
        {(art.error || vfx.error || unreadable.length > 0) && (
          <div className="mb-3 flex flex-wrap items-start gap-2 text-sm">
            {art.error && (
              <StageNotice
                title={t.art.loadFailed}
                details={art.error}
                action={{ label: t.assets.retry, run: art.refresh }}
              />
            )}
            {vfx.error && (
              <StageNotice
                title={t.assets.vfx.loadFailed}
                details={vfx.error}
                action={{ label: t.assets.retry, run: vfx.refresh }}
              />
            )}
            {unreadable.map(({ file, error: details }) => (
              <StageNotice key={file} title={t.art.unreadable(file)} details={details} />
            ))}
          </div>
        )}
        {error && <Notice role="alert">{error}</Notice>}
        {filters.status !== "all" && (
          <Button
            type="button"
            variant="tinted"
            size="sm"
            className="mb-3"
            aria-label={t.assets.clearFilter(t.assets.statuses[filters.status])}
            onClick={() => filter({ ...filters, status: "all" })}
          >
            <X size={13} /> {t.assets.statuses[filters.status]}
          </Button>
        )}
        {!empty ? (
          <Gallery layout={layout} filter={filters.kind}>
            {models.map((model) => (
              <ModelCard key={"art:" + model.id} model={model} art={art} />
            ))}
            {effects.map(({ file, effect }) => (
              <EffectCard key={"vfx:" + file} effect={effect} open={() => vfx.open(file)} />
            ))}
            {matching.map((asset) => {
              const revision = asset.revisions[0];
              const Icon = kindIcons[asset.kind];
              return (
                <Card key={asset.id}>
                  <CardButton
                    onClick={() => onOpen(asset.id)}
                    aria-label={t.assets.open(asset.name)}
                  >
                    <Cover kind={asset.kind}>
                      <Preview revision={revision} file={api.file} />
                    </Cover>
                    <CardTitle>
                      <Icon size={13} />
                      <span className="truncate" title={asset.name}>
                        {asset.name}
                      </span>
                    </CardTitle>
                    {layout === "list" && (
                      <span className="w-1/5 text-xs text-muted">
                        {t.assets.generators[revision.generator]}
                      </span>
                    )}
                    <CardMeta>
                      <RevisionStatus status={revision.status} />
                      <span>v{revision.version}</span>
                      <CardFormat>{formats[revision.mime]}</CardFormat>
                    </CardMeta>
                  </CardButton>
                  <div
                    className={
                      layout === "list"
                        ? "absolute top-1/2 right-3 -translate-y-1/2"
                        : "absolute top-3 right-3 rounded-md bg-panel opacity-0 group-hover/card:opacity-100 has-aria-pressed:opacity-100 has-focus-visible:opacity-100"
                    }
                  >
                    <Favorite asset={asset} api={api} onError={setError} />
                  </div>
                </Card>
              );
            })}
          </Gallery>
        ) : loading ? (
          <EmptyState role="status">{t.assets.loading}</EmptyState>
        ) : (
          !api.error &&
          !art.error &&
          !vfx.error && (
            <CatalogEmpty
              kind={filters.kind}
              onClear={filteredOut ? () => filter(category) : undefined}
            />
          )
        )}
        {presets.length > 0 && (
          <section className="w-full" aria-label={t.art.presets}>
            <h3 className="mt-5 mb-2.5 text-xs font-semibold text-muted">{t.art.presets}</h3>
            <Gallery layout={layout} filter={filters.kind}>
              {presets.map((model) => (
                <ModelCard key={model.id} model={model} art={art} />
              ))}
            </Gallery>
          </section>
        )}
      </CatalogScroll>
    </>
  );
}

function RevisionPreview({ revision, api }: { revision: AssetRevision; api: AssetsApi }) {
  if (revision.mime === rbxmMime) return <NativeVfxInfo asset={revision} />;
  if (revision.kind === "model")
    return (
      <ModelPreview className="h-[clamp(310px,55vh,600px)]" sample={revision} file={api.file} />
    );
  if (revision.kind === "music" || revision.kind === "sound") {
    return <AudioPlayer sample={revision} file={api.file} label={`v${revision.version}`} />;
  }
  return (
    <RevisionFrame
      className={
        revision.kind === "icon" || revision.kind === "image"
          ? "mx-auto aspect-square w-[min(100%,60vh)]"
          : undefined
      }
    >
      <OriginalImage sample={revision} file={api.file} />
    </RevisionFrame>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="flex-none text-muted">{term}</dt>
      <dd className="text-right wrap-anywhere">{children}</dd>
    </div>
  );
}

function RevisionInfo({
  asset,
  revision,
  current,
  project,
  api,
  onLatest,
  onRevise,
  onThread,
}: {
  asset: Asset;
  revision: AssetRevision;
  current: boolean;
  project: Project;
  api: AssetsApi;
  onLatest: () => void;
  onRevise: () => void;
  onThread: (id: ThreadId) => void;
}) {
  const t = useMessages();
  const [upload, showUpload] = useState(false);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState("");
  const { status, threadId } = revision;
  const canAccept = current && (status === "review" || status === "draft");
  const contribute = !useAtomValue(contributionsDisabled) && canContribute(revision);
  const supported = robloxFormatSupported(revision.mime);
  const canUpload = current && supported && (canAccept || status === "accepted");
  const creator = useCreator(api, canUpload);
  const send: SendUpload = (...request) => api.upload(asset, contribute, ...request);
  const roblox = useUpload(revision.id, send);
  const busy = working || roblox.busy;
  const error = failure || roblox.error;
  const date = new Date(revision.createdAt);
  const created = Number.isNaN(date.valueOf()) ? revision.createdAt : date.toLocaleString(t.tag);
  const generator = t.assets.generators[revision.generator];
  const imported = revision.generator === "community";
  const source = imported
    ? revision.sourceUrl
      ? "Intelfy"
      : generator
    : revision.model.toLowerCase().startsWith(generator.toLowerCase())
      ? revision.model
      : [generator, revision.model].filter(Boolean).join(" · ");

  async function run(action: () => Promise<void>) {
    setFailure("");
    setWorking(true);
    try {
      await action();
    } catch (cause) {
      setFailure(message(cause, t.assets.operationFailed));
    } finally {
      setWorking(false);
    }
  }

  async function download() {
    const file = await api.file(revision.id);
    downloadFile(file, downloadName(revision, file.mime));
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-edge bg-panel p-5 text-sm text-panel-ink">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          {t.assets.kinds[asset.kind]} · v{revision.version}
        </h3>
        <RevisionStatus status={status} />
      </div>
      <dl className="grid gap-2.5 text-xs">
        <Fact term={t.assets.format}>{formats[revision.mime]}</Fact>
        <Fact term={t.assets.createdWith}>{source}</Fact>
        <Fact term={t.assets.created}>{created}</Fact>
        {!imported && revision.generator !== "import" && (
          <Fact term={t.assets.seed}>{revision.seed}</Fact>
        )}
        {revision.robloxId && <Fact term={t.assets.robloxId}>{revision.robloxId}</Fact>}
      </dl>
      {!imported && (
        <div className="border-t border-line pt-2.5">
          <h4 className="mb-1 font-semibold">
            {revision.generator === "import" ? t.workspace.importName : t.assets.prompt}
          </h4>
          <p className="leading-normal wrap-anywhere whitespace-pre-wrap">{revision.prompt}</p>
        </div>
      )}
      {threadId ? (
        <Button
          type="button"
          variant="ghost-accent"
          size="sm"
          className="-ml-1.5 self-start"
          onClick={() => onThread(threadId)}
        >
          <MessagesSquare size={15} /> {t.assets.sourceThread} <ArrowUpRight size={13} />
        </Button>
      ) : (
        !imported &&
        revision.generator !== "import" && (
          <div className="text-xs text-muted">{t.assets.createdByYou}</div>
        )
      )}
      <div className="flex flex-wrap gap-1.5 border-t border-line pt-2.5">
        <Button type="button" disabled={busy} onClick={() => void run(download)}>
          <Download size={15} /> {t.assets.download}
        </Button>
        {current && !imported && (
          <Button type="button" onClick={onRevise}>
            <RotateCcw size={15} /> {t.assets.revise}
          </Button>
        )}
        {!current && (
          <Button type="button" variant="primary" onClick={onLatest}>
            {t.assets.latest}
          </Button>
        )}
        {canAccept && !supported && (
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() =>
              void run(() =>
                api.accept({ assetId: asset.id, version: revision.version }, contribute),
              )
            }
          >
            <Check size={15} /> {t.assets.accept(revision.version)}
          </Button>
        )}
        {canUpload && (
          <Button
            type="button"
            variant="primary"
            disabled={busy || creator === undefined}
            onClick={() => {
              setFailure("");
              if (creator) void roblox.start(creator, "");
              else showUpload(true);
            }}
          >
            {canAccept ? <Check size={15} /> : <Upload size={15} />}{" "}
            {busy
              ? t.assets.uploading
              : creator && roblox.uncertain(creator)
                ? t.assets.uploadAgain
                : canAccept
                  ? t.assets.accept(revision.version)
                  : t.assets.upload}
          </Button>
        )}
      </div>
      {canUpload && creator && (
        <Destination creator={creator} disabled={busy} onChange={() => showUpload(true)} />
      )}
      {current && status === "accepted" && !supported && revision.mime !== rbxmMime && (
        <p className="text-xs text-muted">
          {revision.kind === "model" ? t.assets.requireModel : t.assets.requireAudio}
        </p>
      )}
      {!current && <p className="text-xs text-muted">{t.assets.previousRevision}</p>}
      {canAccept && contribute && <p className="text-xs text-muted">{t.assets.contributeNote}</p>}
      {error && <Notice role="alert">{error}</Notice>}
      {current && threadId && (
        <CommentForm
          send={(comment) => api.comment({ assetId: asset.id, version: revision.version }, comment)}
        />
      )}
      {upload && canUpload && (
        <UploadDialog
          name={`${asset.name} · v${revision.version}`}
          project={project.name}
          kind={asset.kind}
          preview={<Preview revision={revision} file={api.file} />}
          submit={status === "accepted" ? t.assets.upload : t.assets.acceptUpload}
          creator={creator ?? null}
          upload={send}
          close={() => showUpload(false)}
        />
      )}
    </div>
  );
}

export function AssetDetail({
  asset,
  version,
  project,
  api,
  onVersion,
  onRevise,
  onThread,
}: {
  asset: Asset;
  version: number | null;
  project: Project;
  api: AssetsApi;
  onVersion: (version: number | null) => void;
  onRevise: () => void;
  onThread: (id: ThreadId) => void;
}) {
  const t = useMessages();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(asset.name);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const latest = asset.revisions[0];
  // An agent can add a version while the creator reads this one, so Accept must not move to it.
  const [opened, setOpened] = useState(latest.version);
  const shown = version ?? opened;
  const revision = asset.revisions.find((item) => item.version === shown) ?? latest;
  function show(next: number) {
    setOpened(latest.version);
    onVersion(next === latest.version ? null : next);
  }
  return (
    <CatalogScroll>
      <div className="mx-auto my-2 w-full max-w-[1140px]">
        <div className="mb-5.5 flex min-w-0 items-center gap-2 text-xs text-muted">
          <span>{t.assets.kinds[asset.kind]}</span>
          <ChevronRight size={14} />
          {editing ? (
            <form
              className="flex flex-1 items-center gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!name.trim() || saving) return;
                setSaving(true);
                setError("");
                try {
                  await api.rename(asset.id, name.trim());
                  setEditing(false);
                } catch (cause) {
                  setError(message(cause, t.assets.operationFailed));
                } finally {
                  setSaving(false);
                }
              }}
            >
              <Input
                size="sm"
                autoFocus
                aria-label={t.workspace.renameItem}
                maxLength={96}
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setEditing(false);
                }}
              />
              <Button variant="primary" disabled={!name.trim() || saving}>
                {t.workspace.saveItem}
              </Button>
              <Button type="button" disabled={saving} onClick={() => setEditing(false)}>
                {t.workspace.cancel}
              </Button>
            </form>
          ) : (
            <>
              <h2
                className="flex-1 truncate text-base font-semibold text-ink"
                ref={heading}
                tabIndex={-1}
              >
                {asset.name}
              </h2>
              <Button
                onClick={() => {
                  setName(asset.name);
                  setEditing(true);
                }}
              >
                {t.workspace.renameItem}
              </Button>
            </>
          )}
          <Favorite asset={asset} api={api} onError={setError} />
        </div>
        {error && <Notice role="alert">{error}</Notice>}
        <div className="grid grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)] items-start gap-6.5 max-[540px]:grid-cols-1">
          <div className="min-w-0">
            <RevisionPreview key={revision.id} revision={revision} api={api} />
            <div
              className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-muted"
              role="group"
              aria-label={t.assets.revisions}
            >
              <span>{t.assets.revisions}</span>
              {asset.revisions.map(({ version: itemVersion }) => (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-w-9"
                  key={itemVersion}
                  aria-pressed={itemVersion === revision.version}
                  onClick={() => show(itemVersion)}
                >
                  v{itemVersion}
                </Button>
              ))}
            </div>
          </div>
          <RevisionInfo
            key={revision.id}
            asset={asset}
            revision={revision}
            current={revision === latest}
            project={project}
            api={api}
            onLatest={() => show(latest.version)}
            onRevise={onRevise}
            onThread={onThread}
          />
        </div>
      </div>
    </CatalogScroll>
  );
}
