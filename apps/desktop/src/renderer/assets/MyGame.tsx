import { useRef } from "react";
import { useMessages } from "../i18n/runtime.ts";
import { useAtomRefresh, useAtomValue, useAtomSet } from "@effect/atom-react";
import type { Project, ReviewEvidence, Thread } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { catalogView } from "./catalogView.ts";
import { kindIcons, emptyFilters } from "./catalogModel.ts";
import { displayThreads, threadPreferences } from "../threadPreferences.ts";
import type { ProjectView } from "../projectViews.tsx";
import {
  Boxes,
  ChartNoAxesCombined,
  CircleCheck,
  Rocket,
  Plus,
  MessagesSquare,
  ArrowUpRight,
} from "../icons.tsx";
import type { ComponentProps, ReactNode } from "react";
import { reviewAtom, threadsAtom } from "../atoms.ts";
import { ProjectMark } from "../ProjectMark.tsx";
import { Button, Pressable } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import gameActionScenes from "./game-actions.webp";
import { RobloxConnection } from "./RobloxConnection.tsx";
import { useAssets } from "./useAssets.ts";

function StatusRow({
  icon,
  label,
  detail,
  children,
}: {
  icon: ReactNode;
  label: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-4 py-3 first:border-t-0">
      <span className="shrink-0 text-muted" aria-hidden>
        {icon}
      </span>
      <dt className="min-w-32 flex-1 text-sm font-medium">
        {label}
        <span className="block text-xs font-normal text-muted">{detail}</span>
      </dt>
      <dd className="text-sm text-muted">{children}</dd>
    </div>
  );
}

function ReviewStatus({ thread }: { thread: Thread }) {
  const t = useMessages();
  const result = useAtomValue(reviewAtom(thread.id));
  const retry = useAtomRefresh(reviewAtom(thread.id));
  const status = AsyncResult.isSuccess(result) ? result.value : undefined;
  const staging = status?.history.find((item) => item.target === "staging");
  const live = status?.history.find((item) => item.target === "live");
  const publication = [
    staging && t.projects.staging(staging.version),
    live && t.projects.live(live.version),
  ]
    .filter(Boolean)
    .join(" · ");
  const evidence = status?.pending?.evidence.reduce<ReviewEvidence | undefined>(
    (latest, item) => (!latest || item.recordedAt > latest.recordedAt ? item : latest),
    undefined,
  );
  const unavailable = AsyncResult.isFailure(result) ? t.projects.unavailable : t.projects.loading;

  return (
    <>
      <StatusRow
        icon={<Rocket size={17} />}
        label={t.projects.publishing}
        detail={t.projects.history}
      >
        {status ? publication || t.projects.noReleases : unavailable}
        {AsyncResult.isFailure(result) && (
          <div role="alert" className="mt-1 max-w-xs text-xs text-danger">
            {t.workspace.reviewError}{" "}
            <details>
              <summary>{t.workspace.errorDetails}</summary>
              {String(Cause.squash(result.cause))}
            </details>
            <Button variant="link" size="inline" onClick={retry}>
              {t.workspace.retry}
            </Button>
          </div>
        )}
      </StatusRow>
      <StatusRow
        icon={<CircleCheck size={17} />}
        label={t.projects.verification}
        detail={thread.title}
      >
        {status
          ? evidence
            ? `${evidence.scenario} · ${t.projects.verdict[evidence.verdict]}`
            : t.projects.noEvidence
          : unavailable}
      </StatusRow>
    </>
  );
}

function SectionTitle(props: ComponentProps<"h2">) {
  return (
    <h2
      className="mt-4.5 mb-2 flex items-center justify-between text-base font-bold tracking-tight"
      {...props}
    />
  );
}

/** The picture is a sprite with three columns and four rows. Each action shows one scene of it. */
function GameAction({
  action,
  icon,
  label,
  onClick,
}: {
  action: "thread" | "asset" | "check";
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <Pressable
      className={cn(
        "rounded-2xl border p-1 text-left text-panel-ink shadow-key hover:-translate-y-px hover:brightness-105 active:translate-y-0.5",
        action === "thread" && "border-tint-rose/45 bg-tint-rose/19 shadow-tint-rose/42",
        action === "asset" && "border-tint-gold/45 bg-tint-gold/19 shadow-tint-gold/42",
        action === "check" && "border-tint-sky/45 bg-tint-sky/19 shadow-tint-sky/42",
      )}
      onClick={onClick}
    >
      <span className="relative block aspect-[2.14] overflow-hidden rounded-lg">
        <img
          alt=""
          src={gameActionScenes}
          draggable={false}
          className={cn(
            "absolute h-[432%] w-[300%] max-w-none",
            action === "check" ? "-top-[112%]" : "-top-[4%]",
            action === "asset" ? "-left-full" : "left-0",
          )}
        />
      </span>
      <strong className="flex items-center gap-1.5 px-1 pt-2 pb-1.5 text-sm tracking-tight">
        {icon}
        {label}
      </strong>
    </Pressable>
  );
}

function ThreadCard({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Pressable
      className="flex items-center gap-3 rounded-xl bg-raised px-3.5 py-2 text-left text-raised-ink hover:bg-selection hover:text-selection-ink"
      onClick={onClick}
    >
      {children}
    </Pressable>
  );
}

export function MyGame({
  project,
  onSelect,
  onView,
  onCreate,
  composer,
}: {
  project: Project;
  onSelect: (thread: Thread) => void;
  onView: (view: ProjectView) => void;
  onCreate: () => void;
  composer: ReactNode;
}) {
  const t = useMessages();
  const list = useAtomValue(threadsAtom(project.id));
  const options = useAtomValue(threadPreferences(project.id));
  const threads = displayThreads(
    AsyncResult.getOrElse(list, () => []),
    options ?? {},
  );
  const { assets, loading, error } = useAssets(project.id);

  const status = useRef<HTMLDListElement>(null);
  const setCatalog = useAtomSet(catalogView(project.id));
  const recent = threads
    .filter((item) => !item.parentThreadId && !options?.[item.id]?.archived)
    .slice(-6)
    .toReversed();
  const reviewThread = recent[0] ?? threads.at(-1);
  function library(id?: string) {
    setCatalog((state) => ({
      ...state,
      filters: emptyFilters,
      notice: "",
      start: null,
      selection: id ? { id, version: null } : null,
    }));
    onView("assets");
  }
  function createAsset() {
    setCatalog((state) => ({
      ...state,
      nonce: state.nonce + 1,
      start: { nonce: state.nonce + 1, kind: "thumbnail" },
      selection: null,
      notice: "",
      filters: emptyFilters,
    }));
    onView("assets");
  }
  return (
    <section
      aria-label={t.projects.views.game.label}
      className="m-(--gap) ml-3.5 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(304px,23vw,370px)] gap-3.5 max-[870px]:flex max-[870px]:flex-col max-[870px]:overflow-auto"
    >
      <div className="overflow-auto px-1 pt-0.5 pb-5 scrollbar-gutter-stable max-[870px]:overflow-visible">
        <h1 className="mb-4 flex items-center gap-2.5 pr-16 text-2xl font-bold tracking-tight wrap-anywhere">
          <ProjectMark project={project} size={24} active />
          {project.name}
        </h1>
        <div className="grid grid-cols-3 gap-2.5">
          <GameAction
            action="thread"
            icon={<Plus size={16} />}
            label={t.projects.newThread}
            onClick={onCreate}
          />
          <GameAction
            action="asset"
            icon={<Plus size={16} />}
            label={t.projects.createAsset}
            onClick={createAsset}
          />
          <GameAction
            action="check"
            icon={<CircleCheck size={16} />}
            label={t.projects.verification}
            onClick={() => status.current?.focus()}
          />
        </div>
        <RobloxConnection key={project.id} project={project} />
        {!!assets.length && (
          <>
            <SectionTitle>
              {t.projects.recentAssets}
              <Button variant="ghost" size="sm" onClick={() => library()}>
                {t.projects.catalog}
                <ArrowUpRight size={14} />
              </Button>
            </SectionTitle>
            <div className="grid grid-cols-6 gap-2.5 max-[1180px]:grid-cols-3">
              {assets.slice(0, 6).map((asset) => {
                const revision = asset.revisions[0];
                const Icon = kindIcons[asset.kind];
                return (
                  <Pressable
                    key={asset.id}
                    className="group/asset text-left"
                    onClick={() => library(asset.id)}
                  >
                    <span className="mb-1.5 grid aspect-[1.8] place-items-center overflow-hidden rounded-lg bg-raised text-mark">
                      {revision.preview.startsWith("data:image/png;base64,") ? (
                        <img alt="" src={revision.preview} className="size-full object-cover" />
                      ) : (
                        <Icon size={28} />
                      )}
                    </span>
                    <strong className="block truncate group-hover/asset:text-mark">
                      {asset.name}
                    </strong>
                    <small className="text-muted">{t.assets.kinds[asset.kind]}</small>
                  </Pressable>
                );
              })}
            </div>
          </>
        )}
        <SectionTitle>
          {t.projects.recentThreads}
          <Button variant="ghost" size="sm" onClick={() => onView("agents")}>
            {t.threads.discussions}
            <ArrowUpRight size={14} />
          </Button>
        </SectionTitle>
        <div data-slot="recent-threads" className="grid gap-1.5">
          {recent.map((item) => (
            <ThreadCard key={item.id} onClick={() => onSelect(item)}>
              <MessagesSquare size={19} />
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{item.title}</strong>
                <small className="block truncate opacity-80">{item.branch}</small>
              </span>
              <ArrowUpRight size={16} />
            </ThreadCard>
          ))}
          {!recent.length && (
            <ThreadCard onClick={onCreate}>
              <Plus size={18} />
              {t.projects.newThread}
            </ThreadCard>
          )}
        </div>
        <SectionTitle>{t.projects.projectStatus}</SectionTitle>
        <dl
          ref={status}
          tabIndex={-1}
          className="overflow-hidden rounded-2xl bg-panel text-panel-ink shadow-lift focus:outline-2 focus:outline-mark"
        >
          {reviewThread ? (
            <ReviewStatus thread={reviewThread} />
          ) : (
            <StatusRow
              icon={<Rocket size={17} />}
              label={t.projects.publishing}
              detail={t.projects.history}
            >
              {AsyncResult.isSuccess(list)
                ? t.projects.noReleases
                : AsyncResult.isFailure(list)
                  ? t.projects.unavailable
                  : t.projects.loading}
            </StatusRow>
          )}
          <StatusRow
            icon={<Boxes size={17} />}
            label={t.projects.projectAssets}
            detail={t.projects.library}
          >
            {error
              ? t.projects.unavailable
              : loading
                ? t.projects.loading
                : t.projects.savedCount(assets.length, t.tag)}
          </StatusRow>
          <StatusRow
            icon={<ChartNoAxesCombined size={17} />}
            label={t.projects.analytics}
            detail={t.projects.analyticsHint}
          >
            {t.projects.planned}
          </StatusRow>
        </dl>
      </div>
      <aside
        data-slot="dashboard-composer"
        className="@container-size/thread-view flex min-w-0 overflow-hidden rounded-2xl border border-line bg-panel text-panel-ink shadow-lift max-[870px]:min-h-[390px]"
      >
        {composer}
      </aside>
    </section>
  );
}
