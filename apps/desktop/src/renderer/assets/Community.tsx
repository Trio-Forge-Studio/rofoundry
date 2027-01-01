import {
  communityPageSize,
  vfxMime,
  isWorktreeKind,
  type WorktreeKind,
} from "@rofoundry/contracts";
import type {
  CommunityAction,
  CommunityItem,
  CommunityPage,
  CommunityQuery,
  ThreadId,
} from "@rofoundry/contracts";
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Globe,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Star,
  UserRound,
} from "../icons.tsx";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Modal } from "../Dialogs.tsx";
import { smallCopy } from "../draftImages.ts";
import { useMessages } from "../i18n/runtime.ts";
import { Button, IconButton } from "../ui/button.tsx";
import { Checkbox, Input, SearchField } from "../ui/input.tsx";
import { Select } from "../ui/select.tsx";
import { AudioPlayer } from "./AudioPlayer.tsx";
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
  DialogActions,
  EmptyState,
  Field,
  Gallery,
  Notice,
  RevisionFrame,
} from "./CatalogParts.tsx";
import { formats, kindIcons } from "./catalogModel.ts";
import { ModelPreview } from "./ModelPreview.tsx";
import { AssetThumbnail } from "./AssetThumbnail.tsx";
import {
  forgetThumbnail,
  imageThumbnailKey,
  keepThumbnail,
  readThumbnail,
} from "./thumbnailCache.ts";
import type { AssetsApi } from "./useAssets.ts";

const CatalogGlb = lazy(() => import("./art/CatalogGlb.tsx"));
const CommunityVfx = lazy(() => import("./vfx/CommunityVfx.tsx"));
const collections = [
  { value: "community", Icon: Globe },
  { value: "favorites", Icon: Star },
  { value: "mine", Icon: UserRound },
  { value: "review", Icon: ShieldCheck },
] as const;
const initial: CommunityQuery = {
  collection: "community",
  query: "",
  sort: "recent",
  kind: "all",
  offset: 0,
};

interface CommunityProps {
  api: AssetsApi;
  projectName: string;
  worktreeTarget?:
    | {
        current: ThreadId;
        items: { value: ThreadId; label: string }[];
        open: (threadId: ThreadId, file: string, kind: WorktreeKind) => void;
      }
    | undefined;
  onImported: (id: string) => void;
}

export function Community({ api, projectName, onImported, worktreeTarget }: CommunityProps) {
  const { assets: t } = useMessages();
  const c = t.community;
  const [query, setQuery] = useState(initial);
  const [result, setResult] = useState<{
    query: CommunityQuery;
    page?: CommunityPage;
    error?: string;
  }>();
  const [canReview, setCanReview] = useState(false);
  const { browse } = api.community;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(
      () => {
        void browse({ ...query, query: query.query.trim() }, signal).then(
          (page) => {
            if (signal.aborted) return;
            setCanReview(page.canReview);
            setResult({ query, page });
          },
          (error) => {
            if (!signal.aborted)
              setResult({
                query,
                error: error instanceof Error ? error.message : t.operationFailed,
              });
          },
        );
      },
      query.query ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [browse, query, t.operationFailed]);
  function filter(change: Partial<CommunityQuery>) {
    setQuery({ ...query, offset: 0, ...change });
  }
  const refresh = () => setQuery({ ...query });
  /** Replaces one item and keeps the query, so the page stays and nothing loads again. */
  const update = (item: CommunityItem) =>
    setResult((current) =>
      current?.page
        ? {
            ...current,
            page: {
              ...current.page,
              items: current.page.items.map((old) => (old.id === item.id ? item : old)),
            },
          }
        : current,
    );
  const { page, error } = result?.query === query ? result : {};
  const filtered = query.kind !== "all" || query.query.trim() !== "";
  const next = page?.nextOffset;
  return (
    <>
      <CatalogBar>
        <div
          className="flex min-w-0 flex-wrap items-center gap-1"
          role="group"
          aria-label={c.collections.community}
        >
          {collections.map(
            ({ value, Icon }) =>
              (value !== "review" || canReview) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  key={value}
                  aria-pressed={query.collection === value}
                  onClick={() => filter({ collection: value })}
                >
                  <Icon size={15} /> {c.collections[value]}
                </Button>
              ),
          )}
        </div>
        <div className="flex items-center gap-1 max-[720px]:ml-auto">
          <SearchField
            className="w-[clamp(120px,17vw,208px)]"
            aria-label={c.search}
            placeholder={c.search}
            maxLength={120}
            value={query.query}
            onChange={(event) => filter({ query: event.target.value })}
          />
          <Select<CommunityQuery["kind"]>
            label={t.assetType}
            variant="ghost"
            value={query.kind}
            items={(["all", "icon", "image", "model", "sound", "animation", "vfx"] as const).map(
              (value) => ({
                value,
                label: t.filters[value === "sound" ? "audio" : value],
              }),
            )}
            onValueChange={(kind) => filter({ kind })}
          />
          <Select<CommunityQuery["sort"]>
            label={c.sort}
            variant="ghost"
            value={query.sort}
            items={[
              { value: "recent", label: c.recent },
              { value: "popular", label: c.popular },
            ]}
            onValueChange={(sort) => filter({ sort })}
          />
        </div>
      </CatalogBar>
      <CatalogScroll aria-busy={!page && !error}>
        {error ? (
          <Notice>
            <p role="alert">{error}</p>
            <Button type="button" onClick={refresh}>
              {t.retry}
            </Button>
          </Notice>
        ) : !page ? (
          <EmptyState role="status">{t.loading}</EmptyState>
        ) : !page.items.length ? (
          <EmptyState>
            <p role="status">{filtered || query.offset ? t.noAssets : c.empty[query.collection]}</p>
            {filtered && (
              <Button type="button" onClick={() => filter({ query: "", kind: "all" })}>
                {t.clearFilters}
              </Button>
            )}
          </EmptyState>
        ) : (
          <Gallery layout="grid" filter={query.kind}>
            {page.items.map((item) => (
              <CommunityCard
                key={item.id}
                api={api}
                item={item}
                projectName={projectName}
                worktreeTarget={worktreeTarget}
                onImported={onImported}
                review={page.canReview && query.collection === "review"}
                favorites={query.collection === "favorites"}
                refresh={refresh}
                update={update}
              />
            ))}
          </Gallery>
        )}
      </CatalogScroll>
      {(query.offset > 0 || next != null) && (
        <div className="flex items-center justify-center gap-3 border-t border-line bg-panel p-2 text-xs text-panel-muted">
          <IconButton
            type="button"
            aria-label={c.previous}
            disabled={!query.offset}
            onClick={() => filter({ offset: Math.max(0, query.offset - communityPageSize) })}
          >
            <ChevronLeft size={16} />
          </IconButton>
          <span role="status">{c.page(1 + Math.floor(query.offset / communityPageSize))}</span>
          <IconButton
            type="button"
            aria-label={c.next}
            disabled={next == null}
            onClick={() => {
              if (next != null) filter({ offset: next });
            }}
          >
            <ChevronRight size={16} />
          </IconButton>
        </div>
      )}
    </>
  );
}

interface CardProps extends CommunityProps {
  item: CommunityItem;
  review: boolean;
  /** Shown in the favorites collection, which an item leaves when it loses its star. */
  favorites: boolean;
  refresh: () => void;
  update: (item: CommunityItem) => void;
}

const original = (data: string) => "data:image/png;base64," + data;
const isOriginal = (image: string) => image.startsWith("data:image/png;");

function CommunityCard(props: CardProps) {
  const { assets: t, tag } = useMessages();
  const { item, api, review } = props;
  const { file } = api.community;
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState<string>();
  const cover = useRef<HTMLSpanElement>(null);
  const Icon = kindIcons[item.kind];
  const approved = item.status === "approved";
  useEffect(() => {
    const target = cover.current;
    if (!target || item.mime !== "image/png") return undefined;
    const key = imageThumbnailKey(item.sha256);
    if (!approved) void forgetThumbnail(key);
    // A reviewer always judges the original.
    const keep = approved && !review;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const saved = keep && (await readThumbnail(key));
      if (signal.aborted) return;
      if (saved) return setImage(saved);
      const { data } = await file(item.id, signal);
      if (signal.aborted) return;
      setImage(original(data));
      if (keep) void keepThumbnail(key, signal, () => smallCopy(Uint8Array.fromBase64(data)));
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void load().catch(() => {
        if (!signal.aborted) setImage("");
      });
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [item.id, item.mime, item.sha256, approved, review, file]);
  const needsOriginal = open && !!image && !isOriginal(image);
  useEffect(() => {
    if (!needsOriginal) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const { data } = await file(item.id, signal);
      const next = new Image();
      next.src = original(data);
      // The small copy stays on screen until the original is ready, or for good if it is damaged.
      await next.decode();
      if (!signal.aborted) setImage(next.src);
    }
    void load().catch(() => undefined);
    return () => controller.abort();
  }, [needsOriginal, item.id, file]);
  const fallback = <Icon className="size-7.5" aria-hidden="true" />;
  const preview =
    item.mime === vfxMime || item.mime === "model/fbx" || item.mime === "model/gltf-binary" ? (
      <AssetThumbnail
        key={item.sha256}
        asset={item}
        file={file}
        fallback={fallback}
        className="absolute inset-0"
      />
    ) : item.mime !== "image/png" ? (
      fallback
    ) : image === undefined ? (
      <LoaderCircle size={16} className="animate-spin" aria-label={t.loading} />
    ) : image ? (
      <CoverImage
        alt={item.name}
        src={image}
        // An async decode would leave the frame empty while the original replaces the small copy.
        decoding={open ? "sync" : "async"}
        draggable={false}
        onError={() => setImage("")}
      />
    ) : (
      <span className="p-3 text-xs text-danger">{t.imageLoad}</span>
    );
  return (
    <Card>
      <CardButton aria-label={t.open(item.name)} onClick={() => setOpen(true)}>
        <Cover ref={cover} kind={item.kind}>
          {preview}
        </Cover>
        <CardTitle>
          <Icon size={13} />
          <span className="truncate" title={item.name}>
            {item.name}
          </span>
          {item.favorite && <Star size={13} filled aria-label={t.statuses.favorites} />}
        </CardTitle>
        <CardMeta>
          {item.reported ? (
            <span className="text-warning">{t.community.reported}</span>
          ) : item.mine || item.status !== "approved" ? (
            t.community.status[item.status]
          ) : (
            t.community.uses(item.uses, tag)
          )}
          <CardFormat>{formats[item.mime]}</CardFormat>
        </CardMeta>
      </CardButton>
      {open && <CommunityDetail {...props} preview={preview} close={() => setOpen(false)} />}
    </Card>
  );
}

export function CommunityDetail({
  api,
  projectName,
  worktreeTarget,
  onImported,
  item,
  review,
  favorites,
  refresh,
  update,
  preview,
  close,
}: CardProps & { preview: ReactNode; close: () => void }) {
  const { assets: t, tag, art } = useMessages();
  const c = t.community;
  const destination = item.kind === "animation" ? art : item.kind === "vfx" ? t.vfx : null;
  const { id, mine, status, reported, favorite } = item;
  const approved = status === "approved";
  const moderate = review && !mine && (status === "pending" || (approved && reported));
  const [name, setName] = useState(item.name);
  const [tags, setTags] = useState(item.tags);
  const [verified, setVerified] = useState(false);
  const [chosen, setChosen] = useState<ThreadId>();
  const target =
    worktreeTarget?.items.find((i) => i.value === chosen)?.value ?? worktreeTarget?.current;
  const [confirm, setConfirm] = useState<"report" | "withdraw" | "reject">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const Icon = kindIcons[item.kind];
  const existing = api.assets.find((asset) =>
    asset.revisions.some((revision) => revision.communityId === id),
  );
  const { file, action, add } = api.community;
  async function run(input: CommunityAction | "add") {
    setBusy(true);
    setError("");
    try {
      if (input === "add") {
        if (isWorktreeKind(item.kind)) {
          if (target && worktreeTarget)
            worktreeTarget.open(
              target,
              await api.community.importWorktree(id, target, item.kind),
              item.kind,
            );
        } else onImported(existing?.id ?? (await add(id)).id);
      } else {
        await action(input);
        if (input.action === "withdraw" || input.action === "reject")
          void forgetThumbnail(imageThumbnailKey(item.sha256));
        if (input.action === "favorite") update({ ...item, favorite: input.value });
        else refresh();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.operationFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      busy={busy}
      wide
      dismiss={favorites && !favorite ? refresh : close}
      title={item.name}
      icon={<Icon size={17} />}
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4 text-sm wrap-anywhere">
        {item.kind === "animation" ? (
          <Suspense fallback={<p role="status">{t.loading}</p>}>
            <CatalogGlb id={id} name={item.name} file={file} />
          </Suspense>
        ) : item.kind === "vfx" ? (
          <Suspense fallback={<p role="status">{t.loading}</p>}>
            <CommunityVfx id={id} file={file} />
          </Suspense>
        ) : item.kind === "sound" ? (
          <AudioPlayer
            sample={{ ...item, kind: item.kind, generator: "community" }}
            label={t.kinds.sound}
            file={file}
          />
        ) : item.kind === "model" ? (
          <ModelPreview
            className="h-[clamp(200px,38vh,360px)]"
            sample={{ ...item, generator: "community", preview: "" }}
            file={file}
          />
        ) : (
          <RevisionFrame className="aspect-auto h-[clamp(200px,38vh,360px)]">
            {preview}
          </RevisionFrame>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>
            {t.kinds[item.kind]} · {formats[item.mime]} · {c.status[status]} ·{" "}
            {c.uses(item.uses, tag)}
          </span>
          {reported && <span className="text-warning">{c.reported}</span>}
          {approved && !review && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              type="button"
              aria-pressed={favorite}
              disabled={busy}
              aria-label={t.favorite(item.name, favorite)}
              onClick={() => void run({ action: "favorite", id, value: !favorite })}
            >
              <Star size={15} filled={favorite} /> {t.statuses.favorites}
            </Button>
          )}
        </div>
        {item.tags && !moderate && <p>{item.tags}</p>}
        {item.sourceUrl && (
          <p className="text-xs text-muted break-all">Intelfy · {item.sourceUrl}</p>
        )}
        {error && <Notice role="alert">{error}</Notice>}
        {confirm ? (
          <>
            <p role="alert">{c.confirm[confirm]}</p>
            <DialogActions>
              <Button type="button" disabled={busy} onClick={() => setConfirm(undefined)}>
                {t.cancel}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={busy}
                onClick={() => void run({ action: confirm, id })}
              >
                {c[confirm]}
              </Button>
            </DialogActions>
          </>
        ) : (
          <>
            {moderate && (
              <fieldset disabled={busy} className="grid gap-3">
                <Field label={c.publicName}>
                  <Input
                    maxLength={96}
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
                <Field label={c.tags}>
                  <Input
                    maxLength={240}
                    value={tags}
                    onChange={(event) => setTags(event.target.value)}
                  />
                </Field>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={verified}
                    onChange={(event) => setVerified(event.target.checked)}
                  />
                  {c.rights}
                </label>
              </fieldset>
            )}
            {review && mine && <p>{c.own}</p>}
            {approved &&
              !review &&
              destination &&
              (target && worktreeTarget ? (
                <label className="flex items-center gap-2 text-xs">
                  {destination.worktree}
                  <Select<ThreadId>
                    label={destination.worktree}
                    items={worktreeTarget.items}
                    value={target}
                    onValueChange={setChosen}
                  />
                </label>
              ) : (
                <p>{destination.noWorktree}</p>
              ))}
            {approved && !review && !existing && !destination && (
              <p className="text-xs text-muted">{c.destination(projectName)}</p>
            )}
            <DialogActions>
              {mine && (approved || status === "pending") && (
                <Button
                  type="button"
                  className="mr-auto"
                  disabled={busy}
                  onClick={() => setConfirm("withdraw")}
                >
                  {c.withdraw}
                </Button>
              )}
              {!mine && approved && !reported && !review && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mr-auto"
                  disabled={busy}
                  onClick={() => setConfirm("report")}
                >
                  <Flag size={14} /> {c.report}
                </Button>
              )}
              {approved && !review && (
                <Button
                  type="button"
                  variant="primary"
                  disabled={busy || (destination !== null && !target)}
                  onClick={() => void run("add")}
                >
                  {existing ? (
                    c.open
                  ) : (
                    <>
                      <Plus size={15} /> {destination ? c.addDocument : c.add}
                    </>
                  )}
                </Button>
              )}
              {moderate && (
                <>
                  <Button type="button" disabled={busy} onClick={() => setConfirm("reject")}>
                    {c.reject}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={busy || !verified || !name.trim()}
                    onClick={() =>
                      void run({ action: "approve", id, name: name.trim(), tags: tags.trim() })
                    }
                  >
                    {approved ? c.resolve : c.approve}
                  </Button>
                </>
              )}
            </DialogActions>
          </>
        )}
      </div>
    </Modal>
  );
}
