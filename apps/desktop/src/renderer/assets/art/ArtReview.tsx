import type { ArtEntry, ThreadId } from "@rofoundry/contracts";
import type { AssetCreator } from "@rofoundry/contracts/ipc";
import { Check, CircleCheck } from "../../icons.tsx";
import { useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { contributionsDisabled } from "../contributions.ts";
import { useMessages } from "../../i18n/runtime.ts";
import { CommentForm, Destination, UploadDialog, useCreator, useUpload } from "../Review.tsx";
import { kindIcons } from "../catalogModel.ts";
import type { AssetsApi } from "../useAssets.ts";

type ReviewApi = Pick<AssetsApi, "creator" | "uploadArt" | "commentArt">;

export function ArtReview({
  threadId,
  entry,
  companion,
  previewKey,
  project,
  api,
}: {
  threadId: ThreadId;
  entry: ArtEntry;
  companion: ArtEntry | undefined;
  previewKey: string | undefined;
  project: string;
  api: ReviewApi;
}) {
  const t = useMessages();
  const { file, kind, name, sha256, roblox } = entry;
  const [accepted, setAccepted] = useState<{ sha256: string; id: string }>();
  const [sharing, setSharing] = useState<string>();
  const allowSharing = !useAtomValue(contributionsDisabled) && !entry.imported;
  const [asked, ask] = useState<string>();
  if (asked !== undefined && asked !== previewKey) ask(undefined);
  const onRoblox =
    accepted?.sha256 === sha256 ? accepted.id : roblox?.current ? roblox.id : undefined;
  const creator = useCreator(api, previewKey !== undefined && onRoblox === undefined);

  async function upload(target: AssetCreator, apiKey: string, again: boolean) {
    if (!previewKey) throw new Error(t.art.reviewUnavailable);
    const id = await api.uploadArt(
      {
        threadId,
        file,
        sha256,
        ...(allowSharing && sharing === sha256 ? { contribute: true } : {}),
        ...(companion ? { companion: { file: companion.file, sha256: companion.sha256 } } : {}),
      },
      target,
      apiKey,
      again,
    );
    setAccepted({ sha256, id });
  }

  const { busy, error, uncertain, start } = useUpload(sha256, upload);
  const Icon = kindIcons[kind];
  return (
    <div className="art-review">
      {!entry.submitted && !onRoblox && <p role="status">{t.art.draft}</p>}
      {onRoblox === undefined ? (
        entry.submitted && (
          <>
            <button
              type="button"
              className="primary"
              disabled={!previewKey || busy || creator === undefined}
              onClick={() => (creator ? void start(creator, "") : ask(previewKey))}
            >
              <Check size={15} />{" "}
              {busy
                ? t.assets.uploading
                : creator && uncertain(creator)
                  ? t.assets.uploadAgain
                  : t.assets.accept()}
            </button>
            {allowSharing && (
              <label>
                <input
                  type="checkbox"
                  checked={sharing === sha256}
                  disabled={!previewKey || busy}
                  onChange={(event) => setSharing(event.target.checked ? sha256 : undefined)}
                />{" "}
                {t.art.share}
              </label>
            )}
            {creator && (
              <Destination
                creator={creator}
                disabled={!previewKey || busy}
                onChange={() => ask(previewKey)}
              />
            )}
          </>
        )
      ) : (
        <p className="art-accepted" role="status">
          <CircleCheck size={14} /> {t.assets.statuses.uploaded} <span>{onRoblox}</span>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <CommentForm send={(comment) => api.commentArt(threadId, file, comment)} />
      {asked && asked === previewKey && (
        <UploadDialog
          name={name}
          project={project}
          kind={kind}
          preview={<Icon className="m5-preview-placeholder" aria-hidden="true" />}
          submit={t.assets.acceptUpload}
          creator={creator ?? null}
          upload={upload}
          close={() => ask(undefined)}
        />
      )}
    </div>
  );
}
