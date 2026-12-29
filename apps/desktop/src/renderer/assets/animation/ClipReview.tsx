import type { AnimationUpload, ThreadId } from "@rofoundry/contracts";
import type { AssetCreator } from "@rofoundry/contracts/ipc";
import { Check, CircleCheck, Clapperboard } from "../../icons.tsx";
import { useState } from "react";
import { useMessages } from "../../i18n/runtime.ts";
import { CommentForm, Destination, UploadDialog, useCreator, useUpload } from "../Review.tsx";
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
  // The digest the creator saw when the dialog opened. The agent can save the file behind it.
  const [asked, ask] = useState<string>();
  const onRoblox =
    accepted.sha256 === sha256
      ? accepted.animationId
      : roblox?.current
        ? roblox.animationId
        : undefined;
  const creator = useCreator(api, onRoblox === undefined);

  async function upload(seen: string, target: AssetCreator, apiKey: string, again: boolean) {
    const clip = { threadId, file, sha256: seen };
    const animationId = await api.uploadAnimation(clip, target, apiKey, again);
    setAccepted({ sha256: seen, animationId });
  }
  const { busy, error, uncertain, start } = useUpload(sha256, (...request) =>
    upload(sha256, ...request),
  );

  return (
    <div className="motion-review">
      {onRoblox === undefined ? (
        <>
          <button
            type="button"
            className="primary"
            disabled={busy || creator === undefined}
            onClick={() => (creator ? void start(creator, "") : ask(sha256))}
          >
            <Check size={15} />{" "}
            {busy
              ? t.assets.uploading
              : creator && uncertain(creator)
                ? t.assets.uploadAgain
                : t.assets.accept()}
          </button>
          {creator && (
            <Destination creator={creator} disabled={busy} onChange={() => ask(sha256)} />
          )}
        </>
      ) : (
        <p className="motion-accepted" role="status">
          <CircleCheck size={14} /> {t.assets.statuses.uploaded} <span>{onRoblox}</span>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <CommentForm send={(comment) => api.commentAnimation(threadId, file, comment)} />
      {asked !== undefined && (
        <UploadDialog
          name={name}
          project={project}
          kind="animation"
          preview={<Clapperboard className="m5-preview-placeholder" aria-hidden="true" />}
          submit={t.assets.acceptUpload}
          creator={creator ?? null}
          upload={(...request) => upload(asked, ...request)}
          close={() => ask(undefined)}
        />
      )}
    </div>
  );
}
