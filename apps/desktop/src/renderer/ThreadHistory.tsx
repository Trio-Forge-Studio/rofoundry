import { useMessages } from "./i18n/runtime.ts";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Popover } from "@base-ui/react/popover";
import { threadPreferences, historyOpen, historyCollapsed } from "./threadPreferences.ts";
import { searchThreadsAtom } from "./atoms.ts";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { Project, StudioSession, Thread } from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import {
  Archive,
  Columns2,
  LayoutGrid,
  PanelsTopLeft,
  Rows2,
  Plus,
  PanelLeft,
  ChevronDown,
  CirclePause,
  Clock,
  History,
  LoaderCircle,
  Pencil,
  Pin,
  Search,
  TriangleAlert,
  X,
} from "./icons.tsx";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { studioAtom, threadActivityAtom } from "./atoms.ts";
import { ProviderMark } from "./ProviderControls.tsx";
import { ThreadActivity } from "./ThreadActivity.tsx";
import { threadAge, threadDays } from "./threadRows.ts";
import "./thread-history.css";

function subscribeWidth(notify: () => void) {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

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
  visible,
  minimumWidth,
  focused,
  tabs,
  create,
  split,
  arrange,
  ...list
}: ThreadListProps & {
  readonly project: Project;
  visible: readonly string[];
  minimumWidth: number;
  /** One thread fills the window, so the list opens from the toolbar instead of taking its width. */
  focused: boolean;
  /** The open threads to switch between, in place of their count. */
  tabs: ReactNode;
  create: () => void;
  split: (axis: "x" | "y") => void;
  arrange: (kind: "grid" | "columns") => void;
}) {
  const messages = useMessages();
  const t = messages.threads;
  const [open, setOpen] = useAtom(historyOpen(project.id));
  const waiting = useAtomValue(threadActivityAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.projects[project.id]?.waiting : undefined,
  );
  const [collapsed = false, setCollapsed] = useAtom(historyCollapsed(project.id));
  const history = useRef<HTMLElement>(null);
  const wide = useSyncExternalStore(
    subscribeWidth,
    () => {
      const width = window.innerWidth;
      const historyWidth = Math.min(340, Math.max(264, width * 0.22));
      return width >= 1000 && width - 78 - historyWidth - 3 * 9 >= minimumWidth;
    },
    () => false,
  );
  const pinnable = wide && !focused;
  const expanded = pinnable && (!collapsed || open);
  useEffect(() => {
    if (!open || !expanded || !history.current) return;
    setCollapsed(false);
    history.current.querySelector("input")?.focus();
    setOpen(false);
  }, [open, setOpen, setCollapsed, expanded]);
  const approval = waiting ? t.waitingCount(waiting) : undefined;
  return (
    <>
      {expanded && (
        <aside ref={history} className="thread-history pinned-history">
          <nav aria-label={t.discussions}>
            <div className="history-title">
              <h2>{t.discussions}</h2>
              <button
                className="primary"
                aria-label={messages.projects.newThread}
                title={messages.projects.newThread}
                onClick={create}
              >
                <Plus size={16} />
              </button>
            </div>
            <ThreadList
              project={project}
              {...list}
              visible={visible}
              close={() => setOpen(false)}
            />
          </nav>
        </aside>
      )}
      <div className="discussion-tools">
        {pinnable ? (
          <button
            className="icon history-toggle"
            aria-label={t.history}
            title={t.history}
            aria-expanded={expanded}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft size={17} />
          </button>
        ) : (
          <Popover.Root open={open && !pinnable} onOpenChange={(next) => setOpen(next)}>
            <Popover.Trigger
              className="toolbar history-popup"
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
                    <ThreadList project={project} {...list} close={() => setOpen(false)} />
                  </nav>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        )}
        {tabs ?? (
          <strong>
            {messages.workspace.openThreads} · {visible.length}
          </strong>
        )}
        {!!waiting && (
          <span className="text-warning" title={approval}>
            {waiting}
          </span>
        )}
        <div className="ml-auto flex split-actions">
          {visible.length > 1 && (
            <>
              <button
                className="icon"
                title={t.columns}
                aria-label={t.columns}
                onClick={() => arrange("columns")}
              >
                <PanelsTopLeft size={16} />
              </button>
              <button
                className="icon"
                title={t.grid}
                aria-label={t.grid}
                onClick={() => arrange("grid")}
              >
                <LayoutGrid size={16} />
              </button>
            </>
          )}
          <button
            className="icon history-new"
            aria-label={messages.projects.newThread}
            title={messages.projects.newThread}
            onClick={create}
          >
            <Plus size={16} />
          </button>
          <button
            className="icon"
            aria-label={messages.workspace.right}
            title={messages.workspace.right}
            onClick={() => split("x")}
          >
            <Columns2 size={16} />
          </button>
          <button
            className="icon"
            aria-label={messages.workspace.below}
            title={messages.workspace.below}
            onClick={() => split("y")}
          >
            <Rows2 size={16} />
          </button>
        </div>
      </div>
    </>
  );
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

const itemClass =
  "row cursor-pointer gap-2 text-sm outline-none data-highlighted:bg-raised data-highlighted:text-raised-ink";

type Entry = { title?: string; pinned?: boolean; archived?: boolean };

function ThreadRow({
  thread,
  current,
  phase,
  snippet,
  now,
  pinned,
  archived,
  onOpen,
  update,
}: {
  readonly thread: Thread;
  readonly current: boolean;
  readonly phase: StudioSession["phase"] | undefined;
  readonly snippet: string | undefined;
  readonly now: Date;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly onOpen: () => void;
  readonly update: (patch: Entry) => void;
}) {
  const messages = useMessages();
  const w = messages.workspace;
  const [renaming, setRenaming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  // The keyboard goes back to the row. Leaving the field keeps the focus where it went.
  const leave = () => {
    flushSync(() => setRenaming(false));
    row.current?.focus();
  };
  const rename = (title: string) => {
    if (title.trim() && title.trim() !== thread.title) update({ title: title.trim() });
  };
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger className="thread-row">
        {renaming ? (
          <form
            className="thread-rename"
            onContextMenu={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const title = field.current!.value;
              leave();
              rename(title);
            }}
          >
            <input
              ref={field}
              aria-label={w.renameItem}
              maxLength={120}
              defaultValue={thread.title}
              onFocus={(event) => event.target.select()}
              onBlur={(event) => {
                setRenaming(false);
                rename(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                leave();
              }}
            />
          </form>
        ) : (
          <button
            ref={row}
            className="thread-open"
            title={thread.title}
            aria-current={current}
            onClick={onOpen}
          >
            <span className="thread-line">
              <span className="thread-title">{thread.title}</span>
              <time
                dateTime={thread.createdAt}
                title={new Date(thread.createdAt).toLocaleString(messages.tag)}
              >
                {threadAge(thread.createdAt, now, messages)}
              </time>
            </span>
            {snippet && <small className="truncate">{snippet}</small>}
            <span className="thread-line thread-state">
              <ThreadActivity thread={thread} />
              {phase && <StudioIndicator phase={phase} />}
              <ProviderMark id={thread.provider} size={14} />
            </span>
          </button>
        )}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="isolate z-50">
          <ContextMenu.Popup
            className="dropdown-glass min-w-36 rounded-lg p-1 outline-none"
            finalFocus={() => field.current ?? row.current}
          >
            <ContextMenu.Item className={itemClass} onClick={() => setRenaming(true)}>
              <Pencil size={15} />
              {w.renameItem}
            </ContextMenu.Item>
            {!archived && (
              <ContextMenu.Item className={itemClass} onClick={() => update({ pinned: !pinned })}>
                <Pin size={15} />
                {pinned ? w.unpinItem : w.pinItem}
              </ContextMenu.Item>
            )}
            <ContextMenu.Item className={itemClass} onClick={() => update({ archived: !archived })}>
              <Archive size={15} />
              {archived ? w.showAgain : w.archiveItem}
            </ContextMenu.Item>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

function ThreadList({
  threads,
  current,
  onSelect,
  drafts,
  openDrafts,
  project,
  close,
  visible,
}: ThreadListProps & { visible?: readonly string[]; project: Project; close: () => void }) {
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
  const shown =
    !archive && !term && visible ? matched.filter((thread) => visible.includes(thread.id)) : [];
  const rest = matched.filter((thread) => !shown.includes(thread));
  const days = threadDays(
    rest.filter((thread) => !options[thread.id]?.pinned || archive),
    "",
    now,
    messages,
  );
  const pinned = rest.filter((thread) => options[thread.id]?.pinned && !archive);
  const groups = new Map<string, readonly Thread[]>();
  if (shown.length) groups.set(t.onScreen, shown);
  if (pinned.length) groups.set(w.pinnedItems, pinned);
  for (const [label, items] of days) groups.set(label, items);
  const update = (thread: Thread, patch: Entry) =>
    setOptions({ ...options, [thread.id]: { ...options[thread.id], ...patch } });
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
        {threads.some((thread) => options[thread.id]?.archived) || archive ? (
          <button onClick={() => setArchive(!archive)}>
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
            {group.map((thread) => (
              <ThreadRow
                key={thread.id}
                thread={thread}
                current={thread.id === current?.id}
                phase={sessions.find((entry) => entry.threadId === thread.id)?.phase}
                snippet={hits?.items.get(thread.id)}
                now={now}
                pinned={!!options[thread.id]?.pinned}
                archived={archive}
                onOpen={() => {
                  onSelect(thread);
                  close();
                }}
                update={(patch) => update(thread, patch)}
              />
            ))}
          </div>
        ))}
        {!groups.size && (term ? !!hits : archive || (!drafts && !openDrafts)) && (
          <p>{threads.length ? t.noMatches : t.noThreads}</p>
        )}
      </div>
    </>
  );
}
