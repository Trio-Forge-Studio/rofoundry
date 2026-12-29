import type { RigEntry, RigModel, ThreadId } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { AlertTriangle, Box, ChevronDown, FileCode, LoaderCircle } from "../../icons.tsx";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { runtime, Session } from "../../atoms.ts";
import { useMessages } from "../../i18n/runtime.ts";
import { Select } from "../../ui/select.tsx";
import { AnimationPlayer } from "./AnimationPlayer.tsx";
import { guardian } from "./guardian.ts";
import { moth } from "./moth.ts";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { usePolledResult } from "./usePolledResult.ts";
import "./library.css";
import "./rig-library.css";

type RigRow = {
  id: string;
  model: RigModel | undefined;
  error?: string;
  fingerprint?: string | undefined;
};

const examples = [
  { id: "example/guardian", model: guardian },
  { id: "example/moth", model: moth },
] as const;
const empty = Atom.make(AsyncResult.success<readonly RigEntry[]>([]));

function reconcile(entries: readonly RigEntry[], previous: readonly RigRow[]): RigRow[] {
  const known = new Map(previous.map((row) => [row.id, row]));
  return entries.map((entry) => {
    const id = "rigs/" + entry.file;
    const cached = known.get(id);
    if ("error" in entry) {
      return { id, model: cached?.model, fingerprint: cached?.fingerprint, error: entry.error };
    }
    const fingerprint = JSON.stringify(entry.model);
    return {
      id,
      model: cached?.fingerprint === fingerprint ? cached.model : entry.model,
      fingerprint,
    };
  });
}

export function RigPreview({
  model,
  source,
  stale,
  children,
}: {
  model: RigModel;
  source: string;
  stale: boolean;
  children?: ReactNode;
}) {
  const { rigs: m } = useMessages();
  const [selected, setSelected] = useState(model.clips[0]?.name);
  const motion =
    selected === ""
      ? undefined
      : (model.clips.find(({ name }) => name === selected) ?? model.clips[0]);
  const resolved = selected === "" ? "" : motion?.name;
  if (resolved !== selected) setSelected(resolved);
  const clip = useMemo(() => rigPlayback(model, motion), [model, motion]);

  return (
    <AnimationPlayer
      clip={clip}
      source={source}
      stale={stale}
      library={
        <section className="motion-library rig-library" aria-label={m.library}>
          <div className="rig-motion">
            <h3>{m.motion}</h3>
            <Select
              label={m.motion}
              value={resolved ?? ""}
              items={[
                { value: "", label: m.bindPose },
                ...model.clips.map(({ name }) => ({ value: name, label: name })),
              ]}
              onValueChange={setSelected}
            />
          </div>
          {children}
        </section>
      }
    />
  );
}

type ViewerProps = { threadId: ThreadId | undefined; initialFile?: string | undefined };
function RigLibrary({ threadId, initialFile }: ViewerProps) {
  const t = useMessages();
  const m = t.rigs;
  const source = useMemo(
    () =>
      threadId ? runtime.atom(Session.use(({ client }) => client.listRigs({ threadId }))) : empty,
    [threadId],
  );
  const result = usePolledResult(source, threadId !== undefined);
  const entries = AsyncResult.getOrElse(result, () => null);
  const [snapshot, setSnapshot] = useState<{
    entries: readonly RigEntry[] | null;
    files: readonly RigRow[];
  }>({ entries: null, files: [] });
  const [selected, setSelected] = useState(initialFile && "rigs/" + initialFile);
  const focusSelected = useRef(false);
  const files =
    entries && entries !== snapshot.entries ? reconcile(entries, snapshot.files) : snapshot.files;
  if (entries && entries !== snapshot.entries) setSnapshot({ entries, files });

  if (AsyncResult.isInitial(result))
    return (
      <p className="m5-catalog-empty" role="status">
        <LoaderCircle size={16} className="animate-spin" aria-hidden />
        {m.loading}
      </p>
    );

  let error: string | undefined;
  if (AsyncResult.isFailure(result)) {
    const failure = Cause.squash(result.cause);
    error = (failure instanceof Error && failure.message) || m.loadFailed;
  }
  const project =
    files.find((row) => row.id === selected && row.model) ??
    files.find((row) => row.model && row.error === undefined) ??
    files.find((row) => row.model);
  const example = examples.find((row) => row.id === selected);
  const active = example ?? project ?? examples[0];
  const isExample = active !== project;
  const chosen = example?.id ?? project?.id;
  if (chosen !== selected) setSelected(chosen);

  function restoreFocus(button: HTMLButtonElement | null) {
    if (!button || !focusSelected.current) return;
    focusSelected.current = false;
    button.focus();
  }

  function rows(list: readonly RigRow[], builtIn: boolean) {
    const Icon = builtIn ? Box : FileCode;
    return (
      <ul className="motion-clips">
        {list.map(({ id, model, error: issue }) => {
          const file = id.slice(id.indexOf("/") + 1);
          const pressed = id === active.id;
          return (
            <li key={id}>
              {model ? (
                <button
                  type="button"
                  aria-pressed={pressed}
                  ref={pressed ? restoreFocus : undefined}
                  onClick={() => {
                    if (!pressed) focusSelected.current = true;
                    setSelected(id);
                  }}
                  title={builtIn ? model.name : id}
                >
                  <Icon size={15} aria-hidden />
                  <span className="min-w-0">
                    <strong>{model.name}</strong>
                    {!builtIn && <small>{file}</small>}
                  </span>
                </button>
              ) : (
                <strong title={file}>{file}</strong>
              )}
              {issue !== undefined && (
                <p role="alert">
                  <AlertTriangle size={13} aria-hidden />
                  {issue}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <RigPreview
      key={active.id}
      model={active.model ?? guardian}
      source={isExample ? t.assets.vfx.example : active.id}
      stale={!isExample && (project?.error !== undefined || error !== undefined)}
    >
      {files.length > 0 && (
        <>
          <h3>{m.files}</h3>
          {rows(files, false)}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {files.length > 0 ? (
        <details open={isExample}>
          <summary>
            <ChevronDown size={14} aria-hidden />
            {m.examples}
          </summary>
          {rows(examples, true)}
        </details>
      ) : (
        <>
          <h3>{m.examples}</h3>
          {rows(examples, true)}
          {!error && <p>{threadId ? m.emptyWorktree : m.noWorktree}</p>}
        </>
      )}
    </RigPreview>
  );
}

export default function RigViewer(props: ViewerProps) {
  return <RigLibrary key={props.threadId} {...props} />;
}
