import "./dashboard.css";
import { useRef } from "react";
import { useMessages } from "../i18n/runtime.ts";
import { useAtomRefresh, useAtomValue, useAtomSet } from "@effect/atom-react";
import type { Project, ReviewEvidence, Thread } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { catalogView } from "./catalogView.ts";
import { kindIcons, emptyFilters } from "./catalogModel.ts";
import { threadPreferences } from "../threadPreferences.ts";
import type { ProjectView } from "../projectViews.tsx";
import {
  Boxes,
  ChartNoAxesCombined,
  CircleCheck,
  Rocket,
  Plus,
  Waypoints,
  MessagesSquare,
  ArrowUpRight,
} from "../icons.tsx";
import type { ReactNode } from "react";
import { reviewAtom } from "../atoms.ts";
import { ProjectMark } from "../ProjectMark.tsx";
import { useAssets } from "./useAssets.ts";
import { useProjectCheckout } from "./useProjectCheckout.ts";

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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-4 py-3">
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
            <button className="underline" onClick={retry}>
              {t.workspace.retry}
            </button>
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
  const { list, threads, thread } = useProjectCheckout(project.id);
  const reviewThread = thread ?? threads[0];
  const { assets, loading, error } = useAssets(project.id);

  const status = useRef<HTMLDListElement>(null);
  const setCatalog = useAtomSet(catalogView(project.id));
  const options = useAtomValue(threadPreferences(project.id));
  const recent = threads.filter((item) => !options?.[item.id]?.archived).slice(0, 6);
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
    <section aria-label={t.projects.views.game.label} className="dashboard">
      <div className="dashboard-content">
        <h1>
          <ProjectMark project={project} size={24} active />
          {project.name}
        </h1>
        <div className="game-actions">
          <button onClick={onCreate}>
            <span />
            <strong>
              <Plus size={16} />
              {t.projects.newThread}
            </strong>
          </button>
          <button onClick={createAsset}>
            <span />
            <strong>
              <Plus size={16} />
              {t.projects.createAsset}
            </strong>
          </button>
          <button onClick={() => onView("map")}>
            <span />
            <strong>
              <Waypoints size={16} />
              {t.projects.gameMap}
            </strong>
          </button>
          <button onClick={() => status.current?.focus()}>
            <span />
            <strong>
              <CircleCheck size={16} />
              {t.projects.verification}
            </strong>
          </button>
        </div>
        {!!assets.length && (
          <>
            <h2>
              {t.projects.recentAssets}
              <button className="toolbar" onClick={() => library()}>
                {t.projects.catalog}
                <ArrowUpRight size={14} />
              </button>
            </h2>
            <div className="game-assets">
              {assets.slice(0, 6).map((asset) => {
                const revision = asset.revisions[0];
                const Icon = kindIcons[asset.kind];
                return (
                  <button key={asset.id} onClick={() => library(asset.id)}>
                    <span>
                      {revision.preview.startsWith("data:image/png;base64,") ? (
                        <img alt="" src={revision.preview} />
                      ) : (
                        <Icon size={28} />
                      )}
                    </span>
                    <strong className="block truncate">{asset.name}</strong>
                    <small>{t.assets.kinds[asset.kind]}</small>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <h2>
          {t.projects.recentThreads}
          <button className="toolbar" onClick={() => onView("agents")}>
            {t.threads.discussions}
            <ArrowUpRight size={14} />
          </button>
        </h2>
        <div className="game-threads">
          {recent.map((item) => (
            <button key={item.id} onClick={() => onSelect(item)}>
              <MessagesSquare size={19} />
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{item.title}</strong>
                <small className="block truncate">{item.branch}</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
          ))}
          {!recent.length && (
            <button onClick={onCreate}>
              <Plus size={18} />
              {t.projects.newThread}
            </button>
          )}
        </div>
        <h2>{t.projects.projectStatus}</h2>
        <dl ref={status} tabIndex={-1}>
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
      <aside className="dashboard-composer">{composer}</aside>
    </section>
  );
}
