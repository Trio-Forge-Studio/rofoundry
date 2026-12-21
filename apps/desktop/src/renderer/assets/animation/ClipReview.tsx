import type { AnimationUpload, ThreadId } from "@rofoundry/contracts";
import type { AssetCreator } from "@rofoundry/contracts/ipc";
import { Check, CircleCheck, Clapperboard } from "lucide-react";
import { useState } from "react";
import { useMessages } from "../../i18n/runtime.ts";
import { CommentForm, Destination, message, UploadDialog, useCreator } from "../Review.tsx";
import type { AssetsApi } from "../useAssets.ts";

export type ReviewApi = Pick<AssetsApi, "creator" | "uploadAnimation" | "commentAnimation">;

/** The creator's decision on a worktree clip. The thread that wrote it gets the answer. */
export function ClipReview({
  threadId,
  file,
  name,
  sha256,
  roblox,
  project,
  api,
}: {
  threadId: ThreadId;
  file: string;
  name: string;
  sha256: string;
  roblox: AnimationUpload | undefined;
  project: string;
  api: ReviewApi;
}) {
  const t = useMessages();
  // The clip list catches up with an upload at its next poll.
  const [accepted, setAccepted] = useState({ sha256: "", animationId: "" });
  const [asking, ask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const onRoblox =
    accepted.sha256 === sha256
      ? accepted.animationId
      : roblox?.current
        ? roblox.animationId
        : undefined;
  const creator = useCreator(api, onRoblox === undefined);

  async function upload(target: AssetCreator, apiKey: string) {
    const animationId = await api.uploadAnimation({ threadId, file, sha256 }, target, apiKey);
    setAccepted({ sha256, animationId });
  }
  async function accept(target: AssetCreator) {
    setError("");
    setBusy(true);
    try {
      await upload(target, "");
    } catch (cause) {
      setError(message(cause, t.assets.operationFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="motion-review">
      {onRoblox === undefined ? (
        <>
          <button
            type="button"
            className="primary"
            disabled={busy || creator === undefined}
            onClick={() => (creator ? void accept(creator) : ask(true))}
          >
            <Check size={15} /> {busy ? t.assets.uploading : t.assets.accept()}
          </button>
          {creator && <Destination creator={creator} disabled={busy} onChange={() => ask(true)} />}
        </>
      ) : (
        <p className="motion-accepted" role="status">
          <CircleCheck size={14} /> {t.assets.statuses.uploaded} <span>{onRoblox}</span>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <CommentForm send={(comment) => api.commentAnimation(threadId, file, comment)} />
      {asking && (
        <UploadDialog
          name={name}
          project={project}
          kind="animation"
          preview={<Clapperboard className="m5-preview-placeholder" aria-hidden="true" />}
          submit={t.assets.acceptUpload}
          creator={creator ?? null}
          upload={upload}
          close={() => ask(false)}
        />
      )}
    </div>
  );
}
