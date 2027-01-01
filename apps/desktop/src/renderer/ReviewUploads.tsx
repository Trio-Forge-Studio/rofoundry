import { useAtomValue } from "@effect/atom-react";
import type { Review } from "@rofoundry/contracts";
import { TargetId, type AssetCreator } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";
import { useMemo, useState } from "react";
import { contributionsDisabled } from "./assets/contributions.ts";
import { kindIcons } from "./assets/catalogModel.ts";
import { useCreator } from "./assets/Review.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { Checkbox, Input } from "./ui/input.tsx";
import { Select } from "./ui/select.tsx";

const validCreatorId = Schema.is(TargetId);

/** The upload choices of a submitted review form, or undefined when it has no valid creator. */
export function uploadChoices(fields: FormData) {
  const type = fields.get("creatorType") === "group" ? ("group" as const) : ("user" as const);
  const value = fields.get("creatorId");
  const id = typeof value === "string" ? value.trim() : "";
  return validCreatorId(id)
    ? { creator: { type, id }, contribute: fields.get("contribute") === "on" }
    : undefined;
}

/** Lists the models and animations that the publication uploads, with their destination. */
export function ReviewUploads({
  uploads,
  projectId,
  disabled,
}: {
  readonly uploads: Review["uploads"];
  readonly projectId: Review["projectId"];
  readonly disabled: boolean;
}) {
  const messages = useMessages();
  const t = messages.threads;
  const a = messages.assets;
  const api = useMemo(
    () => ({ creator: async () => window.rofoundry.assetCreator(projectId) }),
    [projectId],
  );
  const saved = useCreator(api, true);
  const [edited, setEdited] = useState<AssetCreator>();
  const creator = edited ?? saved ?? { type: "user" as const, id: "" };
  const canShare = !useAtomValue(contributionsDisabled) && uploads.some((item) => !item.imported);
  return (
    <section className="space-y-2" aria-label={t.uploads}>
      <h3 className="text-xs font-semibold">{t.uploads}</h3>
      <ul className="max-h-40 divide-y divide-line overflow-y-auto rounded-md border border-line text-xs">
        {uploads.map(({ file, kind, name, changed }) => {
          const Icon = kindIcons[kind];
          return (
            <li key={file} className="flex items-center gap-2 px-3 py-2">
              <Icon size={14} aria-hidden="true" />
              <span className="min-w-0 truncate">{name}</span>
              <span className="ml-auto text-muted">{changed ? t.uploadChanged : t.uploadNew}</span>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          {a.creatorType}
          <Select<"user" | "group">
            label={a.creatorType}
            value={creator.type}
            items={[
              { value: "user", label: a.user },
              { value: "group", label: a.group },
            ]}
            disabled={disabled}
            onValueChange={(type) => setEdited({ ...creator, type })}
          />
          <Input type="hidden" name="creatorType" value={creator.type} />
        </div>
        <label className="min-w-0 flex-1">
          {creator.type === "user" ? a.userId : a.groupId}
          <Input
            className="mt-2 block w-full"
            name="creatorId"
            inputMode="numeric"
            pattern="[1-9][0-9]{0,18}"
            required
            value={creator.id}
            onChange={(event) => setEdited({ ...creator, id: event.target.value })}
          />
        </label>
      </div>
      {canShare && (
        <label className="flex items-center gap-2 text-xs">
          <Checkbox name="contribute" disabled={disabled} /> {t.shareUploads}
        </label>
      )}
    </section>
  );
}
