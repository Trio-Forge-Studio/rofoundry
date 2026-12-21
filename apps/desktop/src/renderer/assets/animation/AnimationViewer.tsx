import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { AnimationClip, AnimationEntry, ThreadId } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { AlertTriangle, ChevronDown, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { runtime, Session } from "../../atoms.ts";
import { useMessages } from "../../i18n/runtime.ts";
import { AnimationPlayer } from "./AnimationPlayer.tsx";
import { animationExamples } from "./examples.ts";
import "./library.css";

type ClipRow = {
  id: string;
  clip: AnimationClip | undefined;
  error?: string;
  fingerprint?: string | undefined;
};

const examples: ClipRow[] = animationExamples.map((clip) => ({ id: "example/" + clip.name, clip }));
const empty = Atom.make(AsyncResult.success<readonly AnimationEntry[]>([]));

function reconcile(entries: readonly AnimationEntry[], previous: readonly ClipRow[]): ClipRow[] {
  const known = new Map(previous.map((row) => [row.id, row]));
  return entries.map((entry) => {
    const id = "animations/" + entry.file;
    const cached = known.get(id);
    if ("error" in entry) {
      return { id, clip: cached?.clip, fingerprint: cached?.fingerprint, error: entry.error };
    }
    const fingerprint = JSON.stringify(entry.clip);
    return {
      id,
      clip: cached?.fingerprint === fingerprint ? cached.clip : entry.clip,
      fingerprint,
    };
  });
}

function useClips(threadId: ThreadId | undefined) {
  const source = useMemo(
    () =>
      threadId
        ? runtime.atom(Session.use(({ client }) => client.listAnimations({ threadId })))
        : empty,
    [threadId],
  );
  const result = useAtomValue(source);
  const refresh = useAtomRefresh(source);
  const entries = AsyncResult.getOrElse(result, () => null);
  const [snapshot, setSnapshot] = useState<{
    entries: readonly AnimationEntry[] | null;
    files: readonly ClipRow[];
  }>({ entries: null, files: [] });
  const files =
    entries && entries !== snapshot.entries ? reconcile(entries, snapshot.files) : snapshot.files;
  if (entries && entries !== snapshot.entries) setSnapshot({ entries, files });
  useEffect(() => {
    if (!threadId || result.waiting) return undefined;
    let timer = 0;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(refresh, 2500);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [threadId, result, refresh]);
  return { files, result };
}

export default function AnimationViewer({ threadId }: { threadId: ThreadId | undefined }) {
  const t = useMessages();
  const m = t.animation;
  const { files, result } = useClips(threadId);
  const [selected, setSelected] = useState<string>();
  const seconds = useMemo(
    () => new Intl.NumberFormat(t.tag, { maximumFractionDigits: 2 }),
    [t.tag],
  );
  if (AsyncResult.isInitial(result))
    return (
      <p className="m5-catalog-empty" role="status">
        <LoaderCircle size={16} className="animate-spin" />
        {m.loading}
      </p>
    );
  const failure = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : null;
  const error = failure instanceof Error ? failure.message : failure !== null ? m.loadFailed : "";
  const project =
    files.find((row) => row.id === selected && row.clip) ??
    files.find((row) => row.clip && !row.error) ??
    files.find((row) => row.clip);
  const example = examples.find((row) => row.id === selected);
  const active = example ?? project ?? examples[0]!;
  const isExample = active !== project;
  const chosen = example?.id ?? project?.id;
  if (chosen !== selected) setSelected(chosen);

  function rows(list: readonly ClipRow[], builtIn: boolean) {
    return (
      <ul className="motion-clips">
        {list.map(({ id, clip, error: issue }) => {
          const file = id.slice(id.indexOf("/") + 1);
          return (
            <li key={id}>
              {clip ? (
                <button
                  type="button"
                  aria-pressed={id === active.id}
                  onClick={() => setSelected(id)}
                  title={builtIn ? clip.name : id}
                >
                  <span className="motion-rig">{clip.rig}</span>
                  <span className="min-w-0">
                    <strong>{clip.name}</strong>
                    {!builtIn && <small>{file}</small>}
                  </span>
                  <span className="motion-duration">
                    {t.assets.vfx.seconds(seconds.format(clip.duration))}
                  </span>
                </button>
              ) : (
                <strong title={file}>{file}</strong>
              )}
              {issue && (
                <p role="alert">
                  <AlertTriangle size={13} />
                  {issue}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
  const library = (
    <section className="motion-library" aria-label={t.assets.filters.animation}>
      {files.length > 0 && (
        <>
          <h3>{m.clips}</h3>
          {rows(files, false)}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {files.length > 0 ? (
        <details key={isExample ? "examples" : "worktree"} open={isExample}>
          <summary>
            <ChevronDown size={14} />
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
    </section>
  );
  return (
    <AnimationPlayer
      key={active.id}
      clip={active.clip!}
      source={isExample ? t.assets.vfx.example : active.id}
      stale={!isExample && Boolean(active.error || error)}
      library={library}
    />
  );
}
