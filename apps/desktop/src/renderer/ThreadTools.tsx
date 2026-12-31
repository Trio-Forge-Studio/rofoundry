import { useMessages } from "./i18n/runtime.ts";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { BranchReview, MapReview, Thread } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  Box,
  Clock,
  CloudUpload,
  GitPullRequest,
  LoaderCircle,
  MapPinned,
  Pause,
  Play,
  RefreshCw,
  Square,
  TriangleAlert,
} from "./icons.tsx";
import { type ComponentProps, lazy, type ReactNode, Suspense, useState } from "react";

import {
  branchReviewAtom,
  closeStudioAtom,
  mapReviewAtom,
  openStudioAtom,
  reviewAtom,
  studioAtom,
} from "./atoms.ts";
import { Modal } from "./Dialogs.tsx";
import { Button } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";

const MapDialog = lazy(() => import("./MapDialog.tsx"));
const BranchDialog = lazy(() => import("./BranchDialog.tsx"));
const ReviewDialog = lazy(() => import("./ReviewDialog.tsx"));

/** A tool of the thread. In a narrow thread the tools are a menu, where each shows its name. */
export function ToolButton({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "size">) {
  return (
    <Button
      size="sm"
      className={cn(
        "@max-[820px]:w-full @max-[820px]:justify-start @max-[820px]:after:content-[attr(aria-label)]",
        className,
      )}
      {...props}
    >
      {children}
    </Button>
  );
}

/** The words next to a tool's icon, where there is room for them. */
function ToolText({ children }: { readonly children: ReactNode }) {
  return <span className="@max-[820px]:hidden">{children}</span>;
}

export function ThreadTools({
  thread,
  running,
  pending,
  projectPaused,
  cleanupFailed,
  onPause,
  onResume,
  onError,
}: {
  readonly thread: Thread;
  readonly running: boolean | undefined;
  readonly pending: boolean;
  /** The project button resumes the thread, so this one has nothing to do. */
  readonly projectPaused: boolean;
  readonly cleanupFailed: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onError: (text: string) => void;
}) {
  const messages = useMessages();
  const t = messages.threads;
  const review = useAtomValue(reviewAtom(thread.id));
  const studio = useAtomValue(studioAtom);
  const host = AsyncResult.isSuccess(studio) ? studio.value : null;
  const open = useAtomSet(openStudioAtom(thread.id), { mode: "promiseExit" });
  const close = useAtomSet(closeStudioAtom(thread.id), { mode: "promiseExit" });
  const inspect = useAtomSet(branchReviewAtom(thread.id), { mode: "promiseExit" });
  const [warning, setWarning] = useState(false);
  const mapReview = useAtomSet(mapReviewAtom(thread.id), { mode: "promiseExit" });
  const [map, setMap] = useState<MapReview | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [branch, setBranch] = useState<BranchReview>();
  const [publishing, setPublishing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmPause, setConfirmPause] = useState(false);
  const state = host?.sessions.find((entry) => entry.threadId === thread.id);
  const ready = state?.phase === "ready";
  const queued = state?.phase === "queued";
  const starting = state?.phase === "starting";
  const frozen = state?.phase === "unresponsive";
  const canClose = ready || frozen;
  const blocked = busy || pending || thread.paused;
  const askBeforePause = !host || running !== false || !!state;
  const requestPause = () => {
    if (askBeforePause) setConfirmPause(true);
    else onPause();
  };
  const gib = (bytes: number) =>
    t.gib(
      (bytes / 1024 ** 3).toLocaleString(messages.tag, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    );
  const memory = host
    ? [
        state?.memoryBytes ? t.memoryUsed(gib(state.memoryBytes)) : "",
        t.memoryFree(gib(host.availableBytes)),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const status = AsyncResult.isSuccess(review) ? review.value : null;
  const published = status?.last;
  const reviewAction = status?.pending ? t.reviewTarget[status.pending.target] : t.publish;
  const studioAction = canClose
    ? t.closeStudio
    : starting
      ? t.openingStudio
      : queued
        ? t.queuedStudio
        : t.openStudio;
  const action = async <A,>(task: Promise<Exit.Exit<A, unknown>>) => {
    setBusy(true);
    onError("");
    const result = await task;
    setBusy(false);
    if (Exit.isFailure(result)) {
      const error = Cause.squash(result.cause);
      onError(error instanceof Error ? error.message : t.serverError);
      return undefined;
    }
    return result.value;
  };
  return (
    <div className="flex shrink-0 items-center gap-1.5 @max-[820px]:w-full @max-[820px]:min-w-0 @max-[820px]:shrink @max-[820px]:flex-wrap @max-[820px]:gap-0.75">
      <ToolButton
        variant={thread.paused && !projectPaused ? "primary" : "ghost"}
        aria-label={thread.paused ? t.resumeThread : t.pauseThread}
        title={thread.paused ? t.resumeThread : t.pauseHint}
        disabled={busy || pending || projectPaused}
        aria-haspopup={!thread.paused && askBeforePause ? "dialog" : undefined}
        onClick={thread.paused ? onResume : requestPause}
      >
        {thread.paused ? (
          <>
            <Play size={14} />
            <ToolText>{t.resume}</ToolText>
          </>
        ) : (
          <Pause size={15} />
        )}
      </ToolButton>
      {thread.paused && cleanupFailed && (
        <ToolButton
          aria-label={t.retryCleanup}
          title={t.retryCleanup}
          disabled={busy || pending}
          aria-haspopup={askBeforePause ? "dialog" : undefined}
          onClick={requestPause}
        >
          <RefreshCw size={14} />
          <ToolText>{t.retryCleanup}</ToolText>
        </ToolButton>
      )}
      {confirmPause && (
        <Modal
          open
          title={thread.paused ? t.confirmCleanup : t.confirmPause}
          icon={<Pause size={16} />}
          dismiss={() => setConfirmPause(false)}
        >
          <div className="space-y-4 p-5">
            <p>
              {t.pauseEffect}
              {(state || !host) && " " + t.saveEdits}
            </p>
            <p className="text-muted">
              {t.pauseResume}
              {running !== false && " " + t.interrupted}
            </p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmPause(false)}>{t.cancel}</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirmPause(false);
                  onPause();
                }}
              >
                {thread.paused ? t.retryCleanup : t.pauseThread}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <ToolButton
        variant="ghost"
        aria-label={studioAction}
        disabled={blocked || starting || !host}
        title={
          frozen
            ? t.recover
            : ready
              ? [
                  t.rojoReady,
                  t.rojoPort + " " + state.port,
                  t.companion + " " + state.version,
                  "PID " + state.pid,
                  memory,
                ].join(" · ")
              : [
                  studioAction,
                  !starting &&
                    host?.lowMemory &&
                    host.memoryThresholdGiB !== null &&
                    t.memoryThreshold(host.memoryThresholdGiB),
                  memory,
                ]
                  .filter(Boolean)
                  .join(" · ")
        }
        onClick={() => {
          if (!canClose && host?.lowMemory) {
            setWarning(true);
            return;
          }
          void action(canClose ? close(undefined) : open(undefined));
        }}
      >
        {starting ? (
          <LoaderCircle size={15} className="animate-spin" />
        ) : frozen ? (
          <TriangleAlert size={15} className="text-warning" />
        ) : ready ? (
          <Square size={14} />
        ) : queued ? (
          <Clock size={15} />
        ) : (
          <Box size={15} className={host?.lowMemory ? "text-warning" : ""} />
        )}
        <ToolText>
          {studioAction}
          {ready && state.memoryBytes ? " · " + gib(state.memoryBytes) : ""}
        </ToolText>
        {ready && (
          <span
            className="size-1.5 rounded-full bg-success ring-3 ring-success/11"
            aria-label={t.rojoReady}
          />
        )}
      </ToolButton>
      <ToolButton
        variant={map ? "primary" : "secondary"}
        title={map ? (map.diff ? t.reviewMap(map.name) : t.captureMap(map.name)) : t.mapEdits}
        aria-label={t.mapEdits}
        disabled={blocked || frozen}
        onClick={async () => {
          const current = await action(mapReview({ type: "read" }));
          if (current !== undefined && (!current || !("warning" in current))) {
            setMap(current);
            setMapOpen(true);
          }
        }}
      >
        <MapPinned size={15} />
      </ToolButton>
      {mapOpen && !thread.paused && (
        <Suspense fallback={null}>
          <MapDialog
            threadId={thread.id}
            ready={ready}
            frozen={frozen}
            review={map}
            setReview={setMap}
            dismiss={() => setMapOpen(false)}
          />
        </Suspense>
      )}
      <ToolButton
        aria-label={t.reviewBranch}
        title={t.reviewBranch}
        disabled={busy}
        onClick={async () => {
          const result = await action(inspect(undefined));
          if (result) setBranch(result);
        }}
      >
        <GitPullRequest size={15} />
      </ToolButton>
      <span className="my-0.75 hidden h-px w-full bg-line @max-[820px]:block" />
      <ToolButton
        variant={status?.pending ? "primary" : "secondary"}
        aria-label={reviewAction}
        title={
          published
            ? reviewAction +
              " · " +
              t.lastPublished(t.destination[published.target], published.version)
            : reviewAction
        }
        disabled={busy || AsyncResult.isInitial(review)}
        onClick={() => {
          if (!status) onError(messages.workspace.reviewError);
          else setPublishing(true);
        }}
      >
        <CloudUpload size={15} />
        <ToolText>
          {reviewAction}
          {!status?.pending && published && (
            <span className="ml-1.5 text-xs text-success">
              {t.target[published.target]} v{published.version}
            </span>
          )}
        </ToolText>
      </ToolButton>
      {warning && !thread.paused && (
        <Modal open title={t.lowMemory} icon={<Box size={16} />} dismiss={() => setWarning(false)}>
          <div className="space-y-4 p-5">
            <p>{t.lowMemoryWarning(memory)}</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setWarning(false)}>{t.cancel}</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setWarning(false);
                  void action(open(undefined));
                }}
              >
                {t.openAnyway}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {branch && (
        <Suspense fallback={null}>
          <BranchDialog review={branch} dismiss={() => setBranch(undefined)} />
        </Suspense>
      )}
      {publishing && status && (
        <Suspense fallback={null}>
          <ReviewDialog threadId={thread.id} status={status} dismiss={() => setPublishing(false)} />
        </Suspense>
      )}
    </div>
  );
}
