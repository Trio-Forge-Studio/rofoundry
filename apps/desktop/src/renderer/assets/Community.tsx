import {
  vfxMime,
  isWorktreeKind,
  rigMime,
  animationMime,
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
  Search,
  ShieldCheck,
  Star,
  UserRound,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Modal } from "../Dialogs.tsx";
import { useMessages } from "../i18n/runtime.ts";
import { Select } from "../ui/select.tsx";
import { AudioPlayer } from "./AudioPlayer.tsx";
import { formats, kindIcons } from "./catalogModel.ts";
import { ModelPreview } from "./ModelPreview.tsx";
import type { AssetsApi } from "./useAssets.ts";

const CommunityMotion = lazy(() => import("./animation/CommunityMotion.tsx"));
const CommunityVfx = lazy(() => import("./vfx/CommunityVfx.tsx"));
const collections = [
  { value: "community", Icon: Globe },
  { value: "favorites", Icon: Star },
  { value: "mine", Icon: UserRound },
  { value: "review", Icon: ShieldCheck },
] as const;
const pageSize = 12;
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
  const thumbnail = useRef<HTMLCanvasElement>(null);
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
  const { page, error } = result?.query === query ? result : {};
  const filtered = query.kind !== "all" || query.query.trim() !== "";
  const next = page?.nextOffset;
  return (
    <>
      <div className="m5-catalog-bar">
        <div className="m5-catalog-types" role="group" aria-label={c.collections.community}>
          {collections.map(
            ({ value, Icon }) =>
              (value !== "review" || canReview) && (
                <button
                  type="button"
                  className="m5-catalog-button"
                  key={value}
                  aria-pressed={query.collection === value}
                  onClick={() => filter({ collection: value })}
                >
                  <Icon size={15} /> {c.collections[value]}
                </button>
              ),
          )}
        </div>
        <div className="m5-catalog-controls">
          <label className="m5-catalog-search">
            <Search size={14} />
            <input
              type="search"
              aria-label={c.search}
              placeholder={c.search}
              maxLength={120}
              value={query.query}
              onChange={(event) => filter({ query: event.target.value })}
            />
          </label>
          <Select<CommunityQuery["kind"]>
            label={t.assetType}
            variant="ghost"
            value={query.kind}
            items={(
              ["all", "icon", "image", "model", "sound", "rig", "animation", "vfx"] as const
            ).map((value) => ({
              value,
              label: t.filters[value === "sound" ? "audio" : value],
            }))}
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
      </div>
      <canvas ref={thumbnail} className="community-snapshot" aria-hidden="true" />
      <div className="m5-catalog-scroll" aria-busy={!page && !error}>
        {error ? (
          <div className="m5-catalog-error">
            <p role="alert">{error}</p>
            <button type="button" className="secondary" onClick={refresh}>
              {t.retry}
            </button>
          </div>
        ) : !page ? (
          <p role="status" className="m5-catalog-empty">
            {t.loading}
          </p>
        ) : !page.items.length ? (
          <div className="m5-catalog-empty">
            <p role="status">{filtered || query.offset ? t.noAssets : c.empty[query.collection]}</p>
            {filtered && (
              <button
                type="button"
                className="secondary"
                onClick={() => filter({ query: "", kind: "all" })}
              >
                {t.clearFilters}
              </button>
            )}
          </div>
        ) : (
          <ul className="m5-catalog-gallery" data-layout="grid" data-filter={query.kind}>
            {page.items.map((item) => (
              <CommunityCard
                key={item.id}
                api={api}
                item={item}
                projectName={projectName}
                worktreeTarget={worktreeTarget}
                thumbnail={thumbnail}
                onImported={onImported}
                review={page.canReview && query.collection === "review"}
                refresh={refresh}
              />
            ))}
          </ul>
        )}
      </div>
      {(query.offset > 0 || next != null) && (
        <div className="community-pages">
          <button
            type="button"
            className="m5-catalog-button"
            aria-label={c.previous}
            disabled={!query.offset}
            onClick={() => filter({ offset: Math.max(0, query.offset - pageSize) })}
          >
            <ChevronLeft size={16} />
          </button>
          <span role="status">{c.page(1 + Math.floor(query.offset / pageSize))}</span>
          <button
            type="button"
            className="m5-catalog-button"
            aria-label={c.next}
            disabled={next == null}
            onClick={() => {
              if (next != null) filter({ offset: next });
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  );
}

interface CardProps extends CommunityProps {
  item: CommunityItem;
  thumbnail?: React.RefObject<HTMLCanvasElement | null>;
  review: boolean;
  refresh: () => void;
}

function CommunityCard(props: CardProps) {
  const { assets: t, tag } = useMessages();
  const { item, api, thumbnail } = props;
  const { file } = api.community;
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState<string>();
  const cover = useRef<HTMLSpanElement>(null);
  const Icon = kindIcons[item.kind];
  const motion = item.mime === rigMime || item.mime === animationMime;
  useEffect(() => {
    const target = cover.current;
    if (!target || (!motion && item.mime !== "image/png" && item.mime !== vfxMime))
      return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void file(item.id, signal)
        .then(async ({ data }) => {
          if (signal.aborted) return;
          if (item.mime === "image/png") setImage("data:image/png;base64," + data);
          else {
            const { snapshot } = motion
              ? await import("./animation/CommunityMotion.tsx")
              : await import("./vfx/CommunityVfx.tsx");
            if (!signal.aborted && thumbnail?.current)
              setImage(snapshot(thumbnail.current, data, item.mime));
          }
        })
        .catch(() => {
          if (!signal.aborted) setImage("");
        });
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [item.id, item.mime, file, thumbnail, motion]);
  const preview =
    item.mime !== "image/png" && ((!motion && item.mime !== vfxMime) || image === "") ? (
      <Icon className="m5-preview-placeholder" aria-hidden="true" />
    ) : image === undefined ? (
      <LoaderCircle size={16} className="animate-spin" aria-label={t.loading} />
    ) : image ? (
      <img
        alt={item.name}
        src={image}
        decoding="async"
        draggable={false}
        onError={() => setImage("")}
      />
    ) : (
      <span className="p-3 text-xs text-danger">{t.imageLoad}</span>
    );
  return (
    <li className="m5-catalog-card">
      <button
        className="m5-catalog-card-main"
        type="button"
        aria-label={t.open(item.name)}
        onClick={() => setOpen(true)}
      >
        <span ref={cover} className="m5-catalog-cover" data-kind={item.kind}>
          {preview}
        </span>
        <span className="m5-catalog-card-title">
          <Icon size={13} />
          <span className="m5-catalog-truncate" title={item.name}>
            {item.name}
          </span>
          {item.favorite && (
            <Star
              size={13}
              className="fill-current text-warning"
              aria-label={t.statuses.favorites}
            />
          )}
        </span>
        <span className="m5-catalog-card-meta">
          {item.reported ? (
            <span className="text-warning">{t.community.reported}</span>
          ) : item.mine || item.status !== "approved" ? (
            t.community.status[item.status]
          ) : (
            t.community.uses(item.uses, tag)
          )}
          <span className="m5-catalog-format">{formats[item.mime]}</span>
        </span>
      </button>
      {open && <CommunityDetail {...props} preview={preview} close={() => setOpen(false)} />}
    </li>
  );
}

export function CommunityDetail({
  api,
  projectName,
  worktreeTarget,
  onImported,
  item,
  review,
  refresh,
  preview,
  close,
}: CardProps & { preview: ReactNode; close: () => void }) {
  const { assets: t, tag, animation, rigs } = useMessages();
  const c = t.community;
  const destination =
    item.kind === "animation"
      ? animation
      : item.kind === "rig"
        ? rigs
        : item.kind === "vfx"
          ? t.vfx
          : null;
  const { id, mine, status, reported } = item;
  const approved = status === "approved";
  const moderate = review && !mine && (status === "pending" || (approved && reported));
  const [name, setName] = useState(item.name);
  const [tags, setTags] = useState(item.tags);
  const [verified, setVerified] = useState(false);
  const [favorite, setFavorite] = useState(item.favorite);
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
        if (input.action === "favorite") setFavorite(input.value);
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
      dismiss={favorite === item.favorite ? close : refresh}
      title={item.name}
      icon={<Icon size={17} />}
    >
      <div className="community-detail m5-upload-form">
        {item.kind === "rig" || item.kind === "animation" ? (
          <Suspense fallback={<p role="status">{t.loading}</p>}>
            <CommunityMotion id={id} file={file} />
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
          <ModelPreview sample={{ ...item, generator: "community", preview: "" }} file={file} />
        ) : (
          <div className="m5-revision-preview">{preview}</div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>
            {t.kinds[item.kind]} · {formats[item.mime]} · {c.status[status]} ·{" "}
            {c.uses(item.uses, tag)}
          </span>
          {reported && <span className="text-warning">{c.reported}</span>}
          {approved && !review && (
            <button
              className="m5-catalog-button m5-catalog-star ml-auto"
              type="button"
              aria-pressed={favorite}
              disabled={busy}
              aria-label={t.favorite(item.name, favorite)}
              onClick={() => void run({ action: "favorite", id, value: !favorite })}
            >
              <Star size={15} /> {t.statuses.favorites}
            </button>
          )}
        </div>
        {item.tags && !moderate && <p>{item.tags}</p>}
        {item.sourceUrl && (
          <p className="text-xs text-muted break-all">Intelfy · {item.sourceUrl}</p>
        )}
        {error && (
          <p role="alert" className="m5-catalog-error">
            {error}
          </p>
        )}
        {confirm ? (
          <>
            <p role="alert">{c.confirm[confirm]}</p>
            <div className="m5-upload-actions">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setConfirm(undefined)}
              >
                {t.cancel}
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void run({ action: confirm, id })}
              >
                {c[confirm]}
              </button>
            </div>
          </>
        ) : (
          <>
            {moderate && (
              <fieldset disabled={busy}>
                <label>
                  {c.publicName}
                  <input
                    maxLength={96}
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <label>
                  {c.tags}
                  <input
                    maxLength={240}
                    value={tags}
                    onChange={(event) => setTags(event.target.value)}
                  />
                </label>
                <label className="community-rights">
                  <input
                    type="checkbox"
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
            <div className="m5-upload-actions">
              {mine && (approved || status === "pending") && (
                <button
                  type="button"
                  className="secondary mr-auto"
                  disabled={busy}
                  onClick={() => setConfirm("withdraw")}
                >
                  {c.withdraw}
                </button>
              )}
              {!mine && approved && !reported && !review && (
                <button
                  type="button"
                  className="m5-catalog-button mr-auto"
                  disabled={busy}
                  onClick={() => setConfirm("report")}
                >
                  <Flag size={14} /> {c.report}
                </button>
              )}
              {approved && !review && (
                <button
                  type="button"
                  className="primary"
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
                </button>
              )}
              {moderate && (
                <>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => setConfirm("reject")}
                  >
                    {c.reject}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !verified || !name.trim()}
                    onClick={() =>
                      void run({ action: "approve", id, name: name.trim(), tags: tags.trim() })
                    }
                  >
                    {approved ? c.resolve : c.approve}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
