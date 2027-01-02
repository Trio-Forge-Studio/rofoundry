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
import { Button, buttonVariants, IconButton, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { IconLine, IconLineText } from "./ui/icon-line.tsx";
import { Input } from "./ui/input.tsx";
import { menuItemVariants, popupVariants } from "./ui/menu.tsx";
import { Hint } from "./ui/tooltip.tsx";
import { lastActive, shownRows, threadAge, threadSections } from "./threadRows.ts";

function subscribeWidth(notify: () => void) {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

const surface = "flex-col overflow-hidden border border-sidebar-line bg-sidebar text-sidebar-ink";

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
      <aside
        ref={sidebar}
        data-slot="pinned-history"
        className={cn(
          surface,
          "absolute inset-y-(--gap) left-(--gap) flex w-(--history-width) rounded-2xl shadow-lift",
        )}
      >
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
          <Button
            type="button"
            variant="ghost"
            size="sm"
            {...toggle}
            aria-expanded={shown}
            onClick={() => setCollapsed(shown)}
          />
        </Hint>
      ) : (
        <Popover.Root open={open} onOpenChange={(next) => setOpen(next)}>
          <Hint label={t.history}>
            <Popover.Trigger
              className={buttonVariants({ variant: "ghost", size: "sm" })}
              {...toggle}
            />
          </Hint>
          <Popover.Portal>
            <Popover.Positioner
              className="z-50"
              align="start"
              sideOffset={6}
              // The list scrolls in the room that is left instead of moving over the header.
              collisionAvoidance={{ side: "none", fallbackAxisSide: "none" }}
            >
              <Popover.Popup
                className={cn(
                  surface,
                  "flex max-h-[min(580px,var(--available-height))] w-[min(340px,var(--available-width))] rounded-xl text-sm shadow-xl shadow-black/35 outline-none",
                )}
                aria-label={t.history}
              >
                <ThreadList {...props} close={() => setOpen(false)} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
      {!shown && (
        <Hint label={messages.projects.newThread}>
          <IconButton type="button" aria-label={messages.projects.newThread} onClick={props.create}>
            <Plus size={16} />
          </IconButton>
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

const rowClass =
  "flex w-full rounded-md px-2.5 font-medium not-aria-current:hover:bg-sidebar-hover aria-current:bg-selection aria-current:font-bold aria-current:text-selection-ink";

/** An entry of the list with one line. */
function LineRow({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <Pressable
      className={cn(rowClass, "mb-[2px] h-(--thread-height) items-center gap-2", className)}
      {...props}
    />
  );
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
    <LineRow onClick={onOpen} aria-current={current}>
      <SquarePen size={14} className="shrink-0" />
      <IconLineText>{useDraftLabel(id)}</IconLineText>
    </LineRow>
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
  return (
    <span
      className="size-1.5 shrink-0 rounded-full bg-success ring-3 ring-success/11"
      title={t.active}
    />
  );
}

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
  const opener = useRef<HTMLButtonElement>(null);
  // The keyboard goes back to the row. Leaving the field keeps the focus where it went.
  const leave = () => {
    flushSync(() => setRenaming(undefined));
    opener.current?.focus();
  };
  const rename = (title: string) => {
    if (title.trim() && title.trim() !== thread.title) update({ title: title.trim() });
  };
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger className="group/row mb-[2px]">
        {renaming ? (
          <form
            // As tall as the row it replaces.
            className="flex h-(--thread-height) items-center px-0.5"
            onContextMenu={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const title = renaming.text ?? thread.title;
              leave();
              rename(title);
            }}
          >
            <Input
              size="sm"
              className="h-8.5"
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
          <Pressable
            ref={opener}
            className={cn(
              rowClass,
              "group/thread flex-col items-stretch *:not-first:mt-[3px] py-thread-row text-left leading-row group-data-popup-open/row:not-aria-current:bg-sidebar-hover",
            )}
            title={thread.title}
            aria-current={current}
            onClick={onOpen}
          >
            <IconLine>
              {/* The open thread stands out, then the ones that need the user. */}
              <IconLineText
                className={cn(
                  "mr-auto",
                  !current &&
                    "in-data-[section=settled]:text-sidebar-settled in-data-[section=working]:text-sidebar-muted",
                )}
              >
                {thread.title}
              </IconLineText>
              {pinned && <Pin size={14} aria-label={w.pinned} />}
              {phase && <StudioIndicator phase={phase} />}
              <ProviderMark id={thread.provider} size={14} />
              <time
                className="shrink-0 text-xs font-normal text-sidebar-muted group-aria-current/thread:text-current/75"
                dateTime={active}
                title={new Date(active).toLocaleString(messages.tag)}
              >
                <IconLineText className="block">{threadAge(active, now, messages)}</IconLineText>
              </time>
            </IconLine>
            {snippet && <small className="truncate">{snippet}</small>}
            <ThreadActivity thread={thread} state={state} />
          </Pressable>
        )}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="isolate z-50">
          <ContextMenu.Popup
            className={popupVariants()}
            finalFocus={() => field.current ?? opener.current}
          >
            <ContextMenu.Item
              className={menuItemVariants()}
              onClick={() => setRenaming({ id: thread.id })}
            >
              <Pencil size={15} />
              {w.renameItem}
            </ContextMenu.Item>
            {!archived && (
              <ContextMenu.Item
                className={menuItemVariants()}
                onClick={() => update({ pinned: !pinned })}
              >
                <Pin size={15} />
                {pinned ? w.unpinItem : w.pinItem}
              </ContextMenu.Item>
            )}
            <ContextMenu.Item
              className={menuItemVariants()}
              onClick={() => update({ archived: !archived })}
            >
              <Archive size={15} />
              {archived ? w.showAgain : w.archiveItem}
            </ContextMenu.Item>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

const note = "mt-2.5 mb-1.25 ml-2.5 text-xs font-medium text-sidebar-muted";
const sectionTitle = "mx-1 mt-[11px] mb-[5px] text-xs leading-row font-bold text-sidebar-muted";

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
    <nav aria-label={t.discussions} className="flex min-h-0 flex-1 flex-col pt-2">
      <div className="mx-2.5 mt-0.5 mb-3 flex items-center gap-2">
        <h2 className="mr-auto text-base font-bold tracking-tight">{t.discussions}</h2>
        <PauseButton project={project} />
        <Button
          variant="primary"
          size="sm"
          className="w-8"
          aria-label={messages.projects.newThread}
          title={messages.projects.newThread}
          onClick={() => {
            create();
            close?.();
          }}
        >
          <Plus size={16} />
        </Button>
      </div>
      <div className="mx-2.5 mb-1.5 flex h-9.5 flex-none items-center gap-2 rounded-lg bg-sidebar-control pr-1 pl-2.5 text-xs font-medium inset-ring inset-ring-sidebar-line focus-within:inset-ring-sidebar-muted [&_input]:placeholder:text-sidebar-muted">
        <Search size={15} />
        <Input
          variant="bare"
          className="[&::-webkit-search-cancel-button]:hidden"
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
          <IconButton aria-label={t.clearSearch} onClick={closeSearch}>
            <X size={15} />
          </IconButton>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-2 pb-2.5 *:flex-none">
        {archive && <LineRow onClick={() => setArchive(false)}>{t.discussions}</LineRow>}
        {!archive && !term && drafts.length > 0 && (
          <div role="group" aria-label={w.drafts}>
            {drafts.map((id) => (
              <DraftRow key={id} id={id} current={id === current} onOpen={() => show(id)} />
            ))}
          </div>
        )}
        {term && !hits && (
          <p role="status" className={note}>
            {w.searching}
          </p>
        )}
        {hits?.error && (
          <p role="alert" className={note}>
            {w.searchFailure}
          </p>
        )}
        {sections.map((section) => (
          <section
            key={section.id}
            data-section={section.id}
            // The threads that need nothing stay at the bottom, away from the others.
            className="data-[section=settled]:mt-auto"
            aria-labelledby={heading + section.id}
          >
            {foldable && section.id === "settled" ? (
              <h3 className={sectionTitle}>
                <Pressable
                  id={heading + section.id}
                  className="flex h-6.5 w-full items-center gap-2 rounded-md hover:bg-sidebar-hover"
                  aria-expanded={!folded}
                  onClick={() => setFolded(!folded)}
                >
                  {t.sections.settled}
                  <span aria-hidden className="ml-auto tabular-nums">
                    {section.rows.length.toLocaleString(messages.tag)}
                  </span>
                  {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                </Pressable>
              </h3>
            ) : (
              <h3 id={heading + section.id} className={sectionTitle}>
                {t.sections[section.id]}
              </h3>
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
          <p className={note}>{threads.length ? t.noMatches : t.noThreads}</p>
        )}
        {!archive && threads.some((thread) => options[thread.id]?.archived) && (
          <LineRow
            className={sections.at(-1)?.id === "settled" ? undefined : "mt-auto"}
            onClick={() => setArchive(true)}
          >
            <Archive size={14} />
            <IconLineText>{w.archivedItems}</IconLineText>
          </LineRow>
        )}
      </div>
    </nav>
  );
}
