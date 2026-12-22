import { useMessages } from "./i18n/runtime.ts";
import { Popover } from "@base-ui/react/popover";
import { threadPreferences, historyMode } from "./threadPreferences.ts";
import { searchThreadsAtom } from "./atoms.ts";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { Project, StudioSession, Thread } from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import {
  Ellipsis,
  BookOpen,
  ChevronDown,
  CirclePause,
  Clock,
  CornerDownRight,
  History,
  LoaderCircle,
  Pause,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { studioAtom, threadActivityAtom } from "./atoms.ts";
import { ProjectArtwork } from "./ProjectArtwork.tsx";
import { ProjectMemory } from "./ProjectTools.tsx";
import { ProviderMark } from "./ProviderControls.tsx";
import { threadAge, threadDays } from "./threadRows.ts";
import "./thread-history.css";

type ThreadListProps = {
  readonly threads: readonly Thread[];
  readonly current: Thread | undefined;
  readonly onSelect: (thread: Thread) => void;
  readonly drafts?: ReactNode;
  readonly openDrafts?: ReactNode;
  readonly hiddenCount?: number;
};

export function ThreadHistory({
  project,
  onProjects,
  ...list
}: ThreadListProps & {
  readonly project: Project;
  readonly onProjects: () => void;
}) {
  const messages = useMessages();
  const t = messages.threads;
  const [open, setOpen] = useAtom(historyMode(project.id));
  const waiting = useAtomValue(threadActivityAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.projects[project.id]?.waiting : undefined,
  );
  const approval = waiting ? t.waitingCount(waiting) : undefined;
  return (
    <>
      <Popover.Root
        open={open === "history"}
        onOpenChange={(next) => setOpen(next ? "history" : null)}
      >
        <Popover.Trigger
          className="toolbar"
          title={approval ? `${t.history} · ${approval}` : t.history}
          aria-label={t.history}
          aria-description={approval}
        >
          <History size={16} />
          {!!list.hiddenCount && <span className="text-xs">{list.hiddenCount}</span>}
          {waiting ? (
            <span className="flex items-center gap-1 text-warning">
              <CirclePause size={14} />
              {waiting.toLocaleString(messages.tag)}
            </span>
          ) : (
            <ChevronDown size={13} />
          )}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="z-50" align="end" sideOffset={6}>
            <Popover.Popup className="thread-history" aria-label={t.history}>
              <nav aria-label={t.discussions}>
                <ThreadList project={project} {...list} close={() => setOpen(null)} />
                <div className="mx-2 mt-1.5 shrink-0 border-t border-sidebar-line py-1.5">
                  <button
                    className="row py-1.5 text-sidebar-muted hover:bg-selection hover:text-selection-ink"
                    onClick={() => setOpen("memory")}
                  >
                    <BookOpen size={15} />
                    {t.memory}
                  </button>
                </div>
                <ProjectArtwork
                  projectId={project.id}
                  onEdit={() => {
                    setOpen(null);
                    onProjects();
                  }}
                />
              </nav>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {open === "memory" && (
        <ProjectMemory
          projectId={project.id}
          threads={list.threads}
          dismiss={() => setOpen(null)}
        />
      )}
    </>
  );
}

function ThreadIcon({ thread }: { readonly thread: Thread }) {
  const t = useMessages().threads;
  const status = useAtomValue(threadActivityAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.threads[thread.id] : undefined,
  );
  if (status === "waiting")
    return <CirclePause className="text-warning" size={14} aria-label={t.waiting} />;
  if (status === "working")
    return <LoaderCircle size={14} className="motion-safe:animate-spin" aria-label={t.working} />;
  return <ProviderMark id={thread.provider} size={14} />;
}

const studioPhasesAtom = studioAtom.pipe(
  Atom.map((host) =>
    AsyncResult.isSuccess(host)
      ? host.value.sessions.map(({ threadId, phase }) => ({ threadId, phase }))
      : [],
  ),
  Atom.withEquality(Equal.equals),
);

function StudioIndicator({ phase }: { readonly phase: StudioSession["phase"] }) {
  const t = useMessages().threads;
  if (phase === "unresponsive")
    return <TriangleAlert className="shrink-0" size={14} aria-label={t.unresponsive} />;
  if (phase === "queued") return <Clock className="shrink-0" size={14} aria-label={t.queued} />;
  if (phase === "starting")
    return <LoaderCircle size={14} className="motion-safe:animate-spin" aria-label={t.opening} />;
  return <span className="studio-ready shrink-0" title={t.active} />;
}

function ThreadList({
  threads,
  current,
  onSelect,
  drafts,
  openDrafts,
  project,
  close,
}: ThreadListProps & { project: Project; close: () => void }) {
  const messages = useMessages();
  const t = messages.threads;
  const sessions = useAtomValue(studioPhasesAtom);
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const w = messages.workspace;
  const [options = {}, setOptions] = useAtom(threadPreferences(project.id));
  const [archive, setArchive] = useState(false);
  const [menu, setMenu] = useState<string>();
  const [name, setName] = useState("");
  const searchMessages = useAtomSet(searchThreadsAtom(project.id), { mode: "promiseExit" });
  const term = query.trim().toLocaleLowerCase(messages.tag);
  const [found, setFound] = useState<{
    term: string;
    items: ReadonlyMap<string, string>;
    error: boolean;
  }>();
  useEffect(() => {
    if (!term) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      const result = await searchMessages(term);
      if (active)
        setFound({
          term,
          error: Exit.isFailure(result),
          items: new Map(
            Exit.isSuccess(result) ? result.value.map((row) => [row.id, row.snippet]) : [],
          ),
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [term, searchMessages]);
  const hits = term && found?.term === term ? found : undefined;
  const matched = threads.filter(
    (thread) =>
      !!options[thread.id]?.archived === archive &&
      (!term ||
        thread.title.toLocaleLowerCase(messages.tag).includes(term) ||
        hits?.items.has(thread.id)),
  );
  const days = threadDays(
    matched.filter((thread) => !options[thread.id]?.pinned || archive),
    "",
    now,
    messages,
  );
  const pinned = matched.filter((thread) => options[thread.id]?.pinned && !archive);
  const groups = pinned.length ? new Map([[w.pinnedItems, pinned] as const, ...days]) : days;
  const update = (
    thread: Thread,
    patch: { title?: string; pinned?: boolean; archived?: boolean },
  ) => {
    setOptions({ ...options, [thread.id]: { ...options[thread.id], ...patch } });
    setMenu(undefined);
  };
  const search = useRef<HTMLInputElement>(null);
  const closeSearch = () => {
    setQuery("");
    search.current?.focus();
  };
  return (
    <>
      <div className="thread-search">
        <Search size={15} />
        <input
          ref={search}
          aria-label={t.searchThreads}
          placeholder={t.findThread}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.stopPropagation();
              event.preventDefault();
              closeSearch();
            }
          }}
        />
        {query && (
          <button aria-label={t.clearSearch} onClick={closeSearch}>
            <X size={15} />
          </button>
        )}
      </div>
      <div className="thread-list">
        {Object.values(options).some((option) => option.archived) || archive ? (
          <button
            onClick={() => {
              setArchive(!archive);
              setMenu(undefined);
            }}
          >
            {archive ? t.discussions : w.archivedItems}
          </button>
        ) : null}
        {!archive && !term && (
          <div
            onClick={(event) => {
              if (event.target instanceof Element && event.target.closest("button")) close();
            }}
          >
            {openDrafts && (
              <>
                <h3>{w.visibleDrafts}</h3>
                {openDrafts}
              </>
            )}
            {drafts && (
              <>
                <h3>{w.hidden}</h3>
                {drafts}
              </>
            )}
          </div>
        )}
        {term && !hits && <p role="status">{w.searching}</p>}
        {hits?.error && <p role="alert">{w.searchFailure}</p>}
        {Array.from(groups, ([day, group]) => (
          <div key={day}>
            <h3>{day}</h3>
            {group.map((thread) => {
              const session = sessions.find((entry) => entry.threadId === thread.id);
              return (
                <div key={thread.id}>
                  <div className="flex items-center">
                    <button
                      className="min-w-0 flex-1"
                      title={thread.title}
                      aria-current={thread.id === current?.id}
                      onClick={() => {
                        onSelect(thread);
                        close();
                      }}
                    >
                      {thread.parentThreadId && (
                        <CornerDownRight className="shrink-0" size={13} aria-label={t.subagent} />
                      )}
                      {thread.paused ? (
                        <Pause size={14} aria-label={t.paused} />
                      ) : (
                        <ThreadIcon thread={thread} />
                      )}
                      <span className="min-w-0 truncate text-left">
                        {thread.title}
                        {hits?.items.get(thread.id) && (
                          <small className="block truncate">{hits.items.get(thread.id)}</small>
                        )}
                      </span>
                      {session && <StudioIndicator phase={session.phase} />}
                      <time
                        dateTime={thread.createdAt}
                        title={new Date(thread.createdAt).toLocaleString(messages.tag)}
                      >
                        {threadAge(thread.createdAt, now, messages)}
                      </time>
                    </button>
                    <button
                      className="!w-9 shrink-0"
                      aria-expanded={menu === thread.id}
                      aria-label={w.threadActions + " · " + thread.title}
                      onClick={() => {
                        setMenu(menu === thread.id ? undefined : thread.id);
                        setName(thread.title);
                      }}
                    >
                      <Ellipsis size={15} />
                    </button>
                  </div>
                  {menu === thread.id && (
                    <form
                      className="rounded-lg border border-line p-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (name.trim()) update(thread, { title: name.trim() });
                      }}
                    >
                      <input
                        aria-label={w.renameItem}
                        maxLength={120}
                        required
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                      />
                      <div className="flex flex-wrap text-xs">
                        <button className="!w-auto" disabled={!name.trim()}>
                          {w.renameItem}
                        </button>
                        {!archive && (
                          <button
                            type="button"
                            className="!w-auto"
                            onClick={() => update(thread, { pinned: !options[thread.id]?.pinned })}
                          >
                            {options[thread.id]?.pinned ? w.unpinItem : w.pinItem}
                          </button>
                        )}
                        <button
                          type="button"
                          className="!w-auto"
                          onClick={() => update(thread, { archived: !archive })}
                        >
                          {archive ? w.showAgain : w.archiveItem}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        {!groups.size && (term ? !!hits : archive || (!drafts && !openDrafts)) && (
          <p>{threads.length ? t.noMatches : t.noThreads}</p>
        )}
      </div>
    </>
  );
}
