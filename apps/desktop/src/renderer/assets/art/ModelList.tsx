import type { ArtProblem } from "@rofoundry/contracts";
import { useEffect, useEffectEvent, useState } from "react";
import { Box, Plus, Search } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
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
    <span className="art-thumb">{image ? <img src={image} alt="" /> : <Box size={20} />}</span>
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
      <button
        type="button"
        className="art-row"
        aria-pressed={selected}
        title={subject.name}
        onClick={() => onSelect(subject.id)}
      >
        <Thumbnail subject={subject} load={load} />
        <span className="art-row-text">
          <strong>{subject.name}</strong>
          <span>{subject.rig === "Static" ? a.static : a.clips(subject.clips.length)}</span>
        </span>
      </button>
    </li>
  );
}

export function ModelList({
  own,
  presets,
  selected,
  unreadable,
  empty,
  load,
  onSelect,
  onCreate,
}: {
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
    <aside className="art-list" aria-label={a.models}>
      <button type="button" className="primary art-new" title={a.newModel} onClick={onCreate}>
        <Plus size={15} /> <span>{a.newModel}</span>
      </button>
      {own.length > 5 && (
        <label className="art-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            placeholder={a.find}
            aria-label={a.find}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      <div className="art-rows">
        {found.length > 0 && <ul>{found.map(row)}</ul>}
        {own.length === 0 && empty && <p className="art-empty">{empty}</p>}
        {unreadable.map(({ file, error }) => (
          <p key={file} className="art-empty" role="alert" title={error}>
            {a.unreadable(file)}
          </p>
        ))}
        <h3>{a.presets}</h3>
        <ul>{presets.map(row)}</ul>
      </div>
    </aside>
  );
}
