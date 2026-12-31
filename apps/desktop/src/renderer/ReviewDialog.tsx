import { useMessages, type Messages } from "./i18n/runtime.ts";
import { useAtomSet } from "@effect/atom-react";
import {
  type Publication,
  type PublishTarget,
  PublishResult,
  type Review,
  type ReviewStatus,
  type ThreadId,
} from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import { CloudUpload } from "./icons.tsx";
import { useState } from "react";
import { declineReviewAtom, requestReviewAtom } from "./atoms.ts";
import { Modal } from "./Dialogs.tsx";
import { ReviewDetails } from "./ReviewDetails.tsx";
import { ReviewUploads, uploadChoices } from "./ReviewUploads.tsx";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";

function History({ history }: { readonly history: readonly Publication[] }) {
  const messages = useMessages();
  const t = messages.threads;
  return (
    <section aria-label={t.publicationHistory} className="space-y-2">
      <h3 className="font-semibold">{t.projectPublications}</h3>
      {history.length === 0 ? (
        <p className="text-muted">{t.noVersions}</p>
      ) : (
        <ol className="max-h-[42vh] divide-y divide-line overflow-y-auto rounded-lg border border-line text-xs select-text">
          {history.map((entry) => (
            <li key={entry.id} className="space-y-1 px-3 py-2.5">
              <div className="flex flex-wrap items-baseline gap-2">
                <strong className={entry.target === "live" ? "text-success" : ""}>
                  {t.target[entry.target]} v{entry.version}
                </strong>
                <span className="break-all">{t.acceptedBy(entry.acceptedBy)}</span>
                <time dateTime={entry.acceptedAt} className="ml-auto text-muted">
                  {new Date(entry.acceptedAt).toLocaleString(messages.tag)}
                </time>
              </div>
              <p className="font-mono break-all">{entry.commit}</p>
              <p className="text-muted">{t.location(entry.universeId, entry.placeId)}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function promotionHint(t: Messages["threads"], entry: Publication | null, threadId: ThreadId) {
  if (!entry) return t.stageFirst;
  if (entry.target === "live") return t.alreadyLive;
  if (!entry.artifactSha256) return t.stageNew;
  if (entry.threadId !== threadId) return t.promoteThread(entry.version);
  return null;
}

export default function ReviewDialog({
  threadId,
  status,
  dismiss,
}: {
  readonly threadId: ThreadId;
  readonly status: ReviewStatus;
  readonly dismiss: () => void;
}) {
  const t = useMessages().threads;
  const request = useAtomSet(requestReviewAtom, { mode: "promiseExit" });
  const decline = useAtomSet(declineReviewAtom, { mode: "promiseExit" });
  const [review, setReview] = useState<Review | null>(status.pending);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The review whose upload nobody could confirm. Only the user can send that file again.
  const [uncertain, setUncertain] = useState<string>();
  const [notice, setNotice] = useState<{
    target: PublishTarget;
    version: number;
    commit: string;
  }>();
  const { last, pending } = status;
  const hint = promotionHint(t, last, threadId);
  const stale = review && pending?.requestId !== review.requestId;
  const run = async <A,>(task: Promise<Exit.Exit<A, unknown>>, update: (value: A) => void) => {
    setBusy(true);
    setError("");
    setNotice(undefined);
    const result = await task;
    setBusy(false);
    if (Exit.isFailure(result)) {
      const reason = Cause.squash(result.cause);
      setError(reason instanceof Error ? reason.message : t.serverError);
      return;
    }
    update(result.value);
  };
  return (
    <Modal
      title={review ? t.reviewPublication(t.destination[review.target]) : t.publishRoblox}
      icon={<CloudUpload size={18} />}
      open
      wide
      dismiss={dismiss}
      busy={busy}
    >
      {review ? (
        <form
          className="space-y-4 p-5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || stale) return;
            const fields = new FormData(event.currentTarget);
            const field = (name: string) => {
              const value = fields.get(name);
              return typeof value === "string" ? value.trim() : "";
            };
            const { projectId, commit, requestId, target } = review;
            const choices = review.uploads.length > 0 ? uploadChoices(fields) : undefined;
            setBusy(true);
            setError("");
            try {
              const response = await window.rofoundry.acceptPublication({
                threadId,
                projectId,
                commit,
                requestId,
                target,
                universeId: field("universeId"),
                placeId: field("placeId"),
                apiKey: field("apiKey"),
                ...(choices ? { assets: { ...choices, again: uncertain === requestId } } : {}),
              });
              const result = Schema.decodeUnknownSync(PublishResult)(response);
              if (result.ok) {
                setReview(null);
                setNotice({ target, version: result.version, commit: commit.slice(0, 8) });
              } else {
                setError(result.message);
                setUncertain(result.uncertain ? requestId : undefined);
              }
            } catch {
              setError(t.uploadError(t.destination[target]));
            }
            setBusy(false);
          }}
        >
          {review.target === "live" && (
            <p className="text-warning">{t.promoting(review.stagingVersion)}</p>
          )}
          <ReviewDetails review={review} />
          {review.uploads.length > 0 && (
            <ReviewUploads
              key={review.requestId}
              uploads={review.uploads}
              projectId={review.projectId}
              disabled={busy}
            />
          )}
          <div className="flex gap-3">
            <label className="min-w-0 flex-1">
              {t.universeId(t.target[review.target])}
              <Input
                className="mt-2 block w-full"
                name="universeId"
                inputMode="numeric"
                pattern="[1-9][0-9]{0,18}"
                defaultValue={review.universeId}
                readOnly={!!review.universeId}
                required
              />
            </label>
            <label className="min-w-0 flex-1">
              {t.placeId(t.target[review.target])}
              <Input
                className="mt-2 block w-full"
                name="placeId"
                inputMode="numeric"
                pattern="[1-9][0-9]{0,18}"
                defaultValue={review.placeId}
                readOnly={!!review.placeId}
                required
              />
            </label>
          </div>
          <label className="block">
            {t.cloudKey}
            <Input
              className="mt-2 block w-full"
              type="password"
              autoComplete="off"
              name="apiKey"
              placeholder={last ? t.reuseKey : t.enterKey}
            />
          </label>
          <p className="text-xs text-muted">
            {t.keyBefore} <code>universe:publish</code>
            {review.uploads.length > 0 && (
              <>
                , <code>asset:read</code>, <code>asset:write</code>
              </>
            )}{" "}
            {t.keyAfter}
          </p>
          {stale && !busy && (
            <p role="alert" className="text-warning">
              {t.expired}
            </p>
          )}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {!stale && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto"
                disabled={busy}
                onClick={() =>
                  void run(decline({ threadId, requestId: review.requestId }), () =>
                    setReview(null),
                  )
                }
              >
                {t.decline}
              </Button>
            )}
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                setError("");
                setReview(null);
              }}
            >
              {t.publications}
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !!stale}>
              {busy
                ? t.awaiting
                : uncertain === review.requestId
                  ? t.uploadAgain
                  : t.confirmPublication(t.destination[review.target])}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5 p-5">
          {notice && (
            <p role="status" className="text-success">
              {t.published(t.target[notice.target], notice.version, notice.commit)}
            </p>
          )}
          <div className="space-y-3">
            {pending ? (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setReview(pending);
                }}
              >
                {t.reviewTarget[pending.target]}
              </Button>
            ) : (
              <>
                <p>{hint ?? (last && t.promoteOrStage(last.version))}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={hint ? "primary" : "secondary"}
                    disabled={busy}
                    onClick={() => void run(request({ threadId, target: "staging" }), setReview)}
                  >
                    {t.reviewTarget.staging}
                  </Button>
                  <Button
                    variant={hint ? "secondary" : "primary"}
                    disabled={busy || !!hint}
                    onClick={() => void run(request({ threadId, target: "live" }), setReview)}
                  >
                    {t.promote}
                  </Button>
                </div>
              </>
            )}
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
          </div>
          <History history={status.history} />
        </div>
      )}
    </Modal>
  );
}
