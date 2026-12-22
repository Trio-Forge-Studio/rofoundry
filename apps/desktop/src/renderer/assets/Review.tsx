import { TargetId, type AssetCreator } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";
import { Send, Upload } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "../Dialogs.tsx";
import { useMessages } from "../i18n/runtime.ts";
import { Select } from "../ui/select.tsx";
import { UncertainUpload } from "./uncertainUpload.ts";
import type { AssetsApi } from "./useAssets.ts";

const validCreatorId = Schema.is(TargetId);

export function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/** Undefined until the desktop answers, and null until a first upload succeeds. */
export function useCreator(api: Pick<AssetsApi, "creator">, enabled: boolean) {
  const [creator, setCreator] = useState<AssetCreator | null>();
  useEffect(() => {
    if (!enabled) return undefined;
    let open = true;
    const show = (saved: AssetCreator | null) => {
      if (open) setCreator(saved);
    };
    api.creator().then(show, () => show(null));
    return () => {
      open = false;
    };
  }, [api, enabled]);
  return creator;
}

export type SendUpload = (creator: AssetCreator, apiKey: string, again: boolean) => Promise<void>;

/** Sends a version again only when the creator asks after an upload nobody could confirm. */
export function useUpload(version: string, send: SendUpload) {
  const t = useMessages();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState("");
  const target = ({ type, id }: AssetCreator) => `${version} ${type} ${id}`;
  return {
    busy,
    error,
    uncertain: (creator: AssetCreator) => uncertain === target(creator),
    start: async (creator: AssetCreator, apiKey: string) => {
      setError("");
      setBusy(true);
      try {
        await send(creator, apiKey, uncertain === target(creator));
        return true;
      } catch (cause) {
        setUncertain(cause instanceof UncertainUpload ? target(creator) : "");
        setError(message(cause, t.assets.operationFailed));
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
}

export function Destination({
  creator,
  disabled,
  onChange,
}: {
  creator: AssetCreator;
  disabled: boolean;
  onChange: () => void;
}) {
  const t = useMessages();
  return (
    <p className="m5-revision-note">
      {t.assets.uploadsTo(creator.type, creator.id)}{" "}
      <button type="button" className="m5-revision-change" disabled={disabled} onClick={onChange}>
        {t.assets.changeCreator}
      </button>
    </p>
  );
}

export function UploadDialog({
  name,
  project,
  kind,
  preview,
  submit,
  creator,
  upload,
  close,
}: {
  name: string;
  project: string;
  kind: string;
  preview: ReactNode;
  submit: string;
  creator: AssetCreator | null;
  upload: SendUpload;
  close: () => void;
}) {
  const t = useMessages();
  const [creatorType, setCreatorType] = useState<"user" | "group">(creator?.type ?? "user");
  const [creatorId, setCreatorId] = useState(creator?.id ?? "");
  const [apiKey, setApiKey] = useState("");
  const { busy, error, uncertain, start } = useUpload("", upload);
  const target = { type: creatorType, id: creatorId.trim() };
  const valid = validCreatorId(target.id);
  return (
    <Modal
      open
      busy={busy}
      dismiss={close}
      title={t.assets.uploadTitle}
      icon={<Upload size={17} />}
    >
      <form
        className="m5-upload-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !busy) void start(target, apiKey.trim()).then((done) => done && close());
        }}
      >
        <div className="m5-upload-preview">
          <span className="m5-catalog-cover" data-kind={kind}>
            {preview}
          </span>
          <div>
            <strong>{name}</strong>
            <p>{project}</p>
          </div>
        </div>
        <fieldset disabled={busy}>
          <label>
            {t.assets.creatorType}
            <Select<"user" | "group">
              label={t.assets.creatorType}
              value={creatorType}
              items={[
                { value: "user", label: t.assets.user },
                { value: "group", label: t.assets.group },
              ]}
              disabled={busy}
              onValueChange={setCreatorType}
            />
          </label>
          <label>
            {creatorType === "user" ? t.assets.userId : t.assets.groupId}
            <input
              required
              inputMode="numeric"
              aria-invalid={Boolean(target.id && !valid)}
              value={creatorId}
              onChange={(event) => setCreatorId(event.target.value)}
            />
          </label>
          <label>
            {t.assets.apiKey}
            <input
              type="password"
              autoComplete="off"
              placeholder={t.assets.savedKey}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </label>
        </fieldset>
        {error && (
          <p className="m5-catalog-error" role="alert">
            {error}
          </p>
        )}
        <div className="m5-upload-actions">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            {t.assets.cancel}
          </button>
          <button type="submit" className="primary" disabled={!valid || busy}>
            {busy ? t.assets.uploading : uncertain(target) ? t.assets.uploadAgain : submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CommentForm({ send }: { send: (comment: string) => Promise<void> }) {
  const t = useMessages();
  const [comment, setComment] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  async function submit() {
    setState("sending");
    setError("");
    try {
      await send(comment.trim());
      setComment("");
      setState("sent");
    } catch (cause) {
      setError(message(cause, t.assets.operationFailed));
      setState("idle");
    }
  }
  return (
    <form
      className="m5-revision-comment"
      onSubmit={(event) => {
        event.preventDefault();
        if (comment.trim() && state !== "sending") void submit();
      }}
    >
      <textarea
        aria-label={t.assets.comment}
        placeholder={t.assets.comment}
        maxLength={2000}
        rows={2}
        value={comment}
        onChange={(event) => {
          setComment(event.target.value);
          setState("idle");
        }}
      />
      <button type="submit" className="secondary" disabled={!comment.trim() || state === "sending"}>
        <Send size={15} /> {t.assets.sendComment}
      </button>
      {state === "sent" && <span role="status">{t.assets.commentSent}</span>}
      {error && (
        <p className="m5-catalog-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
