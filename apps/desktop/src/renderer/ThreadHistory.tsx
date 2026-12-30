import { useMessages } from "./i18n/runtime.ts";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Popover } from "@base-ui/react/popover";
import {
  threadPreferences,
  historyOpen,
  historyCollapsed,
  settledFolded,
} from "./threadPreferences.ts";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { Project, StudioSession, Thread, ThreadId, ThreadState } from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Plus,
  PanelLeft,
  CirclePause,
  Clock,
  LoaderCircle,
  Pencil,
  Pin,
  Search,
  SquarePen,
  TriangleAlert,
  X,
} from "./icons.tsx";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { searchThreadsAtom, studioAtom, threadActivityAtom, threadsAtom } from "./atoms.ts";
import { ProviderMark } from "./ProviderControls.tsx";
import { ThreadActivity } from "./ThreadActivity.tsx";
import { PauseButton } from "./ProjectPause.tsx";
import { type DraftId, type DraftKey, draftMessage } from "./drafts.ts";
import { draftFiles } from "./draftFiles.ts";
import { draftImages } from "./draftImages.ts";
import { Hint } from "./ui/tooltip.tsx";
import { lastActive, shownRows, threadAge, threadSections } from "./threadRows.ts";
import "./thread-history.css";

function subscribeWidth(notify: () => void) {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

/** The list stays beside the thread in a wide window. In a narrow one it opens over it. */
function useSidebar(project: Project) {
  const [open, setOpen] = useAtom(historyOpen(project.id));
  const [collapsed = false, setCollapsed] = useAtom(historyCollapsed(project.id));
  const wide = useSyncExternalStore(
    subscribeWidth,
    () => window.innerWidth >= 1000,
    () => false,
  );
  return { open, setOpen, setCollapsed, wide, shown: wide && (!collapsed || open) };
}

/** The sections of these threads, as the list shows them. `except` counts as doing nothing. */
function useSections(project: Project, listed: readonly Thread[], except?: DraftKey) {
  const [options = {}] = useAtom(threadPreferences(project.id));
  const states = useAtomValue(threadActivityAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.threads : {},
  );
  const threads = useAtomValue(threadsAtom(project.id), (state) =>
    AsyncResult.isSuccess(state) ? state.value : [],
  );
  const others = Object.fromEntries(Object.entries(states).filter(([id]) => id !== except));
  return threadSections(listed, threads, others, (id) => !!options[id]?.pinned);
}

type SidebarProps = {
  readonly project: Project;
  readonly threads: readonly Thread[];
  /** Unsent new threads. */
  readonly drafts: readonly DraftId[];
  /** The thread or the draft on screen. For a subagent, the thread it works for. */
  readonly current: DraftKey;
  /** The thread or the draft on screen itself. */
  readonly active: DraftKey;
  readonly onOpen: (id: DraftKey) => void;
  readonly create: () => void;
};

export function ThreadSidebar(props: SidebarProps) {
  const { open, setOpen, setCollapsed, shown } = useSidebar(props.project);
  const sidebar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open || !shown || !sidebar.current) return;
    setCollapsed(false);
    sidebar.current.querySelector("input")?.focus();
    setOpen(false);
  }, [open, setOpen, setCollapsed, shown]);
  return (
    shown && (
      <aside ref={sidebar} className="thread-history pinned-history">
        <ThreadList {...props} />
      </aside>
    )
  );
}

/** Opens the list from a thread's header, and stands in for it while it is closed. */
export function SidebarControls(props: SidebarProps) {
  const messages = useMessages();
  const t = messages.threads;
  const { open, setOpen, setCollapsed, wide, shown } = useSidebar(props.project);
  const [options = {}] = useAtom(threadPreferences(props.project.id));
  const elsewhere = props.threads.filter(({ id }) => id !== props.active && !options[id]?.archived);
  const waiting = useSections(props.project, elsewhere, props.active).find(
    ({ id }) => id === "needsYou",
  )?.rows.length;
  const toggle = {
    className: waiting && !shown ? "toolbar shrink-0" : "icon shrink-0",
    "aria-label": t.history,
    "aria-description": waiting ? t.needYou(waiting) : undefined,
    children: (
      <>
        <PanelLeft size={16} />
        {!!waiting && !shown && (
          <span className="flex items-center gap-1 text-xs text-warning">
            <CirclePause size={14} />
            {waiting.toLocaleString(messages.tag)}
          </span>
        )}
      </>
    ),
  };
  return (
    <>
      {wide ? (
        <Hint label={t.history}>
          <button
            type="button"
            {...toggle}
            aria-expanded={shown}
            onClick={() => setCollapsed(shown)}
          />
        </Hint>
      ) : (
        <Popover.Root open={open} onOpenChange={(next) => setOpen(next)}>
          <Hint label={t.history}>
            <Popover.Trigger {...toggle} />
          </Hint>
          <Popover.Portal>
            <Popover.Positioner
              className="z-50"
              align="start"
              sideOffset={6}
              // The list scrolls in the room that is left instead of moving over the header.
              collisionAvoidance={{ side: "none", fallbackAxisSide: "none" }}
            >
              <Popover.Popup className="thread-history" aria-label={t.history}>
                <ThreadList {...props} close={() => setOpen(false)} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
      {!shown && (
        <Hint label={messages.projects.newThread}>
          <button
            type="button"
            className="icon shrink-0"
            aria-label={messages.projects.newThread}
            onClick={props.create}
          >
            <Plus size={16} />
          </button>
        </Hint>
      )}
    </>
  );
}

/** What names a draft: the start of its text, else what it holds. */
export function useDraftLabel(id: DraftId) {
  const t = useMessages().workspace;
  const text = useAtomValue(draftMessage(id))?.trim();
  const images = useAtomValue(draftImages(id)).length;
  const files = useAtomValue(draftFiles(id))?.length ?? 0;
  if (text) return text.split("\n")[0];
  return images ? t.imageCount(images) : files ? t.fileCount(files) : t.newThread;
}

function DraftRow({
  id,
  current,
  onOpen,
}: {
  readonly id: DraftId;
  readonly current: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <button onClick={onOpen} aria-current={current}>
      <SquarePen size={14} className="shrink-0" />
      <span className="truncate">{useDraftLabel(id)}</span>
    </button>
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

/** The new title that the user types. Its row can change section meanwhile, so the list holds it. */
type Renaming = { readonly id: ThreadId; readonly text?: string };

type Entry = { title?: string; pinned?: boolean; archived?: boolean };

function ThreadRow({
  thread,
  state,
  current,
  phase,
  snippet,
  now,
  pinned,
  archived,
  renaming,
  setRenaming,
  onOpen,
  update,
}: {
  readonly thread: Thread;
  readonly state: ThreadState | undefined;
  readonly current: boolean;
  readonly phase: StudioSession["phase"] | undefined;
  readonly snippet: string | undefined;
  readonly now: Date;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly renaming: Renaming | undefined;
  readonly setRenaming: (renaming: Renaming | undefined) => void;
  readonly onOpen: () => void;
  readonly update: (patch: Entry) => void;
}) {
  const messages = useMessages();
  const w = messages.workspace;
  const active = lastActive(thread);
  const field = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  // The keyboard goes back to the row. Leaving the field keeps the focus where it went.
  const leave = () => {
    flushSync(() => setRenaming(undefined));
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
              const title = renaming.text ?? thread.title;
              leave();
              rename(title);
            }}
          >
            <input
              ref={field}
              aria-label={w.renameItem}
              maxLength={120}
              value={renaming.text ?? thread.title}
              // The row came back in another section.
              autoFocus={renaming.text !== undefined}
              onChange={(event) => setRenaming({ id: thread.id, text: event.target.value })}
              onFocus={(event) => {
                if (renaming.text !== undefined) return;
                event.target.select();
                setRenaming({ id: thread.id, text: thread.title });
              }}
              onBlur={(event) => {
                setRenaming(undefined);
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
              {pinned && <Pin size={13} aria-label={w.pinned} />}
              {phase && <StudioIndicator phase={phase} />}
              <ProviderMark id={thread.provider} size={14} />
              <time dateTime={active} title={new Date(active).toLocaleString(messages.tag)}>
                {threadAge(active, now, messages)}
              </time>
            </span>
            {snippet && <small className="truncate">{snippet}</small>}
            <ThreadActivity thread={thread} state={state} />
          </button>
        )}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="isolate z-50">
          <ContextMenu.Popup
            className="dropdown-glass min-w-36 rounded-lg p-1 outline-none"
            finalFocus={() => field.current ?? row.current}
          >
            <ContextMenu.Item className={itemClass} onClick={() => setRenaming({ id: thread.id })}>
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
  onOpen,
  create,
  drafts,
  project,
  close,
}: SidebarProps & { readonly close?: () => void }) {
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
  const [renaming, setRenaming] = useState<Renaming>();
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
  const sections = useSections(project, matched);
  const [folded = false, setFolded] = useAtom(settledFolded(project.id));
  // A search and the archive show all that they found.
  const foldable = !term && !archive;
  const update = (thread: Thread, patch: Entry) =>
    setOptions({ ...options, [thread.id]: { ...options[thread.id], ...patch } });
  const search = useRef<HTMLInputElement>(null);
  const heading = useId();
  const closeSearch = () => {
    setQuery("");
    search.current?.focus();
  };
  const show = (id: DraftKey) => {
    onOpen(id);
    close?.();
  };
  return (
    <nav aria-label={t.discussions}>
      <div className="history-title">
        <h2>{t.discussions}</h2>
        <PauseButton project={project} compact />
        <button
          className="primary"
          aria-label={messages.projects.newThread}
          title={messages.projects.newThread}
          onClick={() => {
            create();
            close?.();
          }}
        >
          <Plus size={16} />
        </button>
      </div>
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
        {archive && <button onClick={() => setArchive(false)}>{t.discussions}</button>}
        {!archive && !term && drafts.length > 0 && (
          <div role="group" aria-label={w.drafts}>
            {drafts.map((id) => (
              <DraftRow key={id} id={id} current={id === current} onOpen={() => show(id)} />
            ))}
          </div>
        )}
        {term && !hits && <p role="status">{w.searching}</p>}
        {hits?.error && <p role="alert">{w.searchFailure}</p>}
        {sections.map((section) => (
          <section
            key={section.id}
            data-section={section.id}
            aria-labelledby={heading + section.id}
          >
            {foldable && section.id === "settled" ? (
              <h3>
                <button
                  id={heading + section.id}
                  className="thread-fold"
                  aria-expanded={!folded}
                  onClick={() => setFolded(!folded)}
                >
                  {t.sections.settled}
                  <span aria-hidden>{section.rows.length.toLocaleString(messages.tag)}</span>
                  {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                </button>
              </h3>
            ) : (
              <h3 id={heading + section.id}>{t.sections[section.id]}</h3>
            )}
            {shownRows(section, foldable && folded, current).map(({ thread, state }) => (
              <ThreadRow
                key={thread.id}
                thread={thread}
                state={state}
                current={thread.id === current}
                phase={sessions.find((entry) => entry.threadId === thread.id)?.phase}
                snippet={hits?.items.get(thread.id)}
                now={now}
                pinned={!!options[thread.id]?.pinned}
                archived={archive}
                renaming={renaming?.id === thread.id ? renaming : undefined}
                setRenaming={setRenaming}
                onOpen={() => show(thread.id)}
                update={(patch) => update(thread, patch)}
              />
            ))}
          </section>
        ))}
        {!sections.length && (term ? !!hits : archive || !drafts.length) && (
          <p>{threads.length ? t.noMatches : t.noThreads}</p>
        )}
        {!archive && threads.some((thread) => options[thread.id]?.archived) && (
          <button className="thread-archive" onClick={() => setArchive(true)}>
            <Archive size={14} />
            {w.archivedItems}
          </button>
        )}
      </div>
    </nav>
  );
}
