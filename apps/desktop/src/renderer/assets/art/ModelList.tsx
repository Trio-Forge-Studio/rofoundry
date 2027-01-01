import type { ArtProblem } from "@rofoundry/contracts";
import { useEffect, useEffectEvent, useState } from "react";
import { Box, Plus } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { Button, Pressable } from "../../ui/button.tsx";
import { cn } from "../../ui/cn.ts";
import { SearchField } from "../../ui/input.tsx";
import { cachedThumbnail } from "../thumbnailCache.ts";
import { openGlb } from "./glb.ts";
import { snapshotGlb } from "./stage.ts";
import type { Subject } from "./subjects.ts";

type Load = (subject: Subject, signal: AbortSignal) => Promise<string>;

function Thumbnail({ subject, load }: { subject: Subject; load: Load | undefined }) {
  const [image, setImage] = useState<string>();
  const id = `art-1:${subject.body.file}:${subject.body.sha256}`;
  const ready = load !== undefined;
  const render = useEffectEvent(async (signal: AbortSignal) =>
    snapshotGlb(await openGlb(await load!(subject, signal))),
  );
  useEffect(() => {
    if (!ready) return undefined;
    const controller = new AbortController();
    cachedThumbnail(id, controller.signal, () => render(controller.signal)).then(
      (data) => {
        if (!controller.signal.aborted) setImage(data);
      },
      // The icon stays.
      () => undefined,
    );
    return () => controller.abort();
  }, [id, ready]);
  return (
    <span className="grid size-14.5 flex-none place-items-center overflow-hidden rounded-lg bg-linear-150 from-thumbnail to-thumbnail-deep text-white/63">
      {image ? <img className="size-full" src={image} alt="" /> : <Box size={20} />}
    </span>
  );
}

function Row({
  subject,
  selected,
  load,
  onSelect,
}: {
  subject: Subject;
  selected: boolean;
  load: Load | undefined;
  onSelect: (id: string) => void;
}) {
  const a = useMessages().art;
  return (
    <li>
      <Pressable
        type="button"
        className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-raised aria-pressed:bg-panel-ink aria-pressed:text-panel"
        aria-pressed={selected}
        title={subject.name}
        onClick={() => onSelect(subject.id)}
      >
        <Thumbnail subject={subject} load={load} />
        <span className="grid min-w-0 *:truncate @max-[120px]/list:hidden">
          <strong className="font-bold">{subject.name}</strong>
          <span className="text-xs leading-normal opacity-70">
            {subject.rig === "Static" ? a.static : a.clips(subject.clips.length)}
          </span>
        </span>
      </Pressable>
    </li>
  );
}

const note =
  "rounded-lg border border-dashed border-edge px-2.5 py-3.5 text-center wrap-anywhere text-panel-muted";

/** A list too narrow for names keeps only its pictures. */
export function ModelList({
  className,
  own,
  presets,
  selected,
  unreadable,
  empty,
  load,
  onSelect,
  onCreate,
}: {
  /** Sets the width. */
  className: string;
  own: readonly Subject[];
  presets: readonly Subject[];
  selected: string | undefined;
  unreadable: readonly (typeof ArtProblem.Type)[];
  /** What to say without models. Absent while they load. */
  empty: string | undefined;
  load: Load | undefined;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const a = useMessages().art;
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const found = own.filter(
    ({ name, clips }) =>
      name.toLowerCase().includes(term) ||
      clips.some((clip) => clip.name.toLowerCase().includes(term)),
  );
  const row = (subject: Subject) => (
    <Row
      key={subject.id}
      subject={subject}
      selected={subject.id === selected}
      load={load}
      onSelect={onSelect}
    />
  );
  return (
    <aside
      className={cn(
        "@container/list flex min-h-0 flex-col gap-2.5 rounded-2xl border border-line bg-panel pt-3 pl-3 text-panel-ink shadow-lift",
        className,
      )}
      aria-label={a.models}
    >
      <Button
        type="button"
        variant="primary"
        className="mr-3"
        title={a.newModel}
        onClick={onCreate}
      >
        <Plus size={15} /> <span className="@max-[120px]/list:hidden">{a.newModel}</span>
      </Button>
      {own.length > 5 && (
        <SearchField
          size="md"
          className="mr-3 @max-[120px]/list:hidden"
          value={query}
          placeholder={a.find}
          aria-label={a.find}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pr-3 pb-3">
        {found.length > 0 && <ul className="grid gap-1">{found.map(row)}</ul>}
        {own.length === 0 && empty && <p className={note}>{empty}</p>}
        {unreadable.map(({ file, error }) => (
          <p key={file} className={note} role="alert" title={error}>
            {a.unreadable(file)}
          </p>
        ))}
        <h3 className="mt-3.5 mb-1.5 text-xs font-semibold text-panel-muted @max-[120px]/list:hidden">
          {a.presets}
        </h3>
        <ul className="grid gap-1">{presets.map(row)}</ul>
      </div>
    </aside>
  );
}
