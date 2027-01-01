import type { Asset } from "@rofoundry/contracts";
import { TargetId, type AssetCreator } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";
import { Send, Upload } from "../icons.tsx";
import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "../Dialogs.tsx";
import { useMessages } from "../i18n/runtime.ts";
import { Button } from "../ui/button.tsx";
import { Input, Textarea } from "../ui/input.tsx";
import { Select } from "../ui/select.tsx";
import { Cover, DialogActions, Field, Notice } from "./CatalogParts.tsx";
import { UncertainUpload } from "./uncertainUpload.ts";
import type { AssetsApi } from "./useAssets.ts";

export const validCreatorId = Schema.is(TargetId);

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
    <p className="text-xs text-muted">
      {t.assets.uploadsTo(creator.type, creator.id)}{" "}
      <Button type="button" variant="link" size="inline" disabled={disabled} onClick={onChange}>
        {t.assets.changeCreator}
      </Button>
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
  kind: Asset["kind"];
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
        className="grid gap-3 p-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !busy) void start(target, apiKey.trim()).then((done) => done && close());
        }}
      >
        <div className="flex items-center gap-2.5">
          <Cover kind={kind} className="w-24 flex-none">
            {preview}
          </Cover>
          <div>
            <strong>{name}</strong>
            <p className="text-muted">{project}</p>
          </div>
        </div>
        <fieldset disabled={busy} className="grid gap-3">
          <Field label={t.assets.creatorType}>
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
          </Field>
          <Field label={creatorType === "user" ? t.assets.userId : t.assets.groupId}>
            <Input
              required
              inputMode="numeric"
              aria-invalid={Boolean(target.id && !valid)}
              value={creatorId}
              onChange={(event) => setCreatorId(event.target.value)}
            />
          </Field>
          <Field label={t.assets.apiKey}>
            <Input
              type="password"
              autoComplete="off"
              placeholder={t.assets.savedKey}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </Field>
        </fieldset>
        {error && <Notice role="alert">{error}</Notice>}
        <DialogActions>
          <Button type="button" disabled={busy} onClick={close}>
            {t.assets.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={!valid || busy}>
            {busy ? t.assets.uploading : uncertain(target) ? t.assets.uploadAgain : submit}
          </Button>
        </DialogActions>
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
      className="flex flex-wrap items-center gap-1.5 text-xs"
      onSubmit={(event) => {
        event.preventDefault();
        if (comment.trim() && state !== "sending") void submit();
      }}
    >
      <Textarea
        className="field-sizing-content max-h-[22vh] basis-full"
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
      <Button type="submit" disabled={!comment.trim() || state === "sending"}>
        <Send size={15} /> {t.assets.sendComment}
      </Button>
      {state === "sent" && <span role="status">{t.assets.commentSent}</span>}
      {error && <Notice role="alert">{error}</Notice>}
    </form>
  );
}
