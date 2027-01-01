import { useMessages, type Messages } from "./i18n/runtime.ts";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  threadMentions,
  type Message,
  type PermissionMode,
  type ProjectId,
  type ThreadHistory,
  type ThreadId,
} from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FilePenLine,
  FileText,
  Hammer,
  CircleHelp,
  CircleStop,
  CircleX,
  Info,
  MessagesSquare,
  Search,
  Terminal,
} from "./icons.tsx";
import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";

import { conversationAtom, readHistoryAtom, threadsAtom } from "./atoms.ts";
import { draftFiles } from "./draftFiles.ts";
import { draftImages } from "./draftImages.ts";
import { type DraftId, draftMessage } from "./drafts.ts";
import { useOpenThread } from "./openThread.ts";
import { CopyButton, MarkdownMessage, MarkdownReply } from "./MarkdownReply.tsx";
import { MessageText, ThreadMention } from "./FileChip.tsx";
import { ReplyFiles } from "./ReplyFiles.tsx";
import { TurnFiles } from "./ComposerImages.tsx";
import { SendingImages, TurnImages } from "./TurnImages.tsx";
import {
  agentReport,
  describeActivity,
  firstLine,
  failedTool,
  messageRows,
  noticeLabel,
  type ActionLabel,
  type StandaloneMessage,
} from "./threadRows.ts";
import { usageLabel } from "./threadUsage.ts";
import { useAppearance } from "./appearance.ts";
import { Button, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";

const icons = {
  command: Terminal,
  file: FilePenLine,
  edit: FilePenLine,
  read: FileText,
  search: Search,
  tool: Hammer,
  notice: Info,
  passed: CircleCheck,
  failed: CircleX,
  unclear: CircleHelp,
};

const iconColor = (kind: ActionLabel["kind"]) =>
  kind === "passed" ? "text-success" : kind === "failed" ? "text-danger" : undefined;

function ToolLabel({
  kind,
  text,
  running,
  className,
}: ActionLabel & { running: boolean; className?: string | undefined }) {
  const Icon = icons[kind];
  return (
    <>
      <Icon size={15} className={iconColor(kind)} />
      <span
        className={cn(
          "truncate",
          running &&
            "bg-linear-105 from-muted from-40% via-ink to-muted to-60% bg-clip-text motion-safe:animate-shimmer motion-safe:not-forced-colors:text-transparent",
          className,
        )}
      >
        {text}
      </span>
    </>
  );
}

const lineClass = "flex min-h-6 items-center gap-1.75";

/** The line that opens the `<details>` around it. */
function ActivitySummary({ children }: { readonly children: ReactNode }) {
  return (
    <summary className={cn(lineClass, "cursor-pointer hover:text-ink")}>
      {children}
      <ChevronRight size={13} className="-ml-1 opacity-70 in-[[open]>summary]:rotate-90" />
    </summary>
  );
}

function toolName(event: Message, t: Messages["threads"]) {
  if (event.kind === "tool") {
    if (event.text === "Run command") return t.runCommand;
    if (event.text === "Edit files") return t.editFiles;
  }
  return event.text;
}

function ToolDetail({ event }: { readonly event: Message }) {
  const name = toolName(event, useMessages().threads);
  return (
    <pre
      className="mt-0.75 mb-1.5 ml-1.75 max-h-44 overflow-auto border-l border-edge px-3.5 py-1 font-mono leading-normal whitespace-pre-wrap text-ink"
      title={name}
    >
      {event.detail || name}
    </pre>
  );
}

const ActivityItem = memo(function ActivityItem({
  event,
  ...action
}: ActionLabel & { readonly event: Message; readonly running: boolean }) {
  const t = useMessages().threads;
  const label = <ToolLabel {...action} />;
  return (
    <li data-message>
      {event.detail || event.kind === "file" ? (
        <details>
          <ActivitySummary>{label}</ActivitySummary>
          <ToolDetail event={event} />
        </details>
      ) : (
        <div className={lineClass} title={toolName(event, t)}>
          {label}
        </div>
      )}
    </li>
  );
});

function Activity({
  events,
  activeToolIds,
}: {
  readonly events: readonly Message[];
  readonly activeToolIds: readonly string[];
}) {
  const messages = useMessages();
  const { items, title, count, verdicts } = describeActivity(events, activeToolIds, messages);
  const single = events.length === 1 ? events[0] : undefined;
  // The open list shows the running action itself, so its count takes the place of the title.
  const counted = title.running && !single;
  return (
    <details
      data-slot="thread-activity"
      className="group/activity px-1 text-sm text-muted has-[+[data-slot^=thread-]]:mb-2"
      data-message={single ? "" : undefined}
    >
      <ActivitySummary>
        <ToolLabel {...title} className={counted ? "group-open/activity:hidden" : undefined} />
        {counted && (
          <span className="hidden group-open/activity:inline">
            {messages.threads.actionCount(count)}
          </span>
        )}
        {verdicts.length > 0 && (
          <span className="flex flex-none items-center gap-2 px-1.5 tabular-nums">
            {messages.threads.playtests}
            {verdicts.map(({ kind, verdict, count: n }) => {
              const Icon = icons[kind];
              const label = messages.threads.verdict[verdict];
              return (
                <span key={kind} className="flex flex-none items-center gap-1" title={label}>
                  <Icon size={13} className={iconColor(kind)} aria-label={label} />
                  {n}
                </span>
              );
            })}
          </span>
        )}
      </ActivitySummary>
      {single ? (
        <ToolDetail event={single} />
      ) : (
        <ul className="max-h-[30vh] overflow-y-auto pl-5.5">
          {items.map((item) => (
            <ActivityItem key={item.event.id} {...item} />
          ))}
        </ul>
      )}
    </details>
  );
}

const ActivityGroup = memo(
  Activity,
  (previous, next) =>
    previous.events.length === next.events.length &&
    previous.events.every(
      (event, i) =>
        event === next.events[i] &&
        previous.activeToolIds.includes(event.id) === next.activeToolIds.includes(event.id),
    ),
);

function Reply({
  threadId,
  text,
  streaming = false,
  animate = false,
}: {
  readonly threadId: ThreadId;
  readonly text: string;
  readonly streaming?: boolean;
  readonly animate?: boolean;
}) {
  return (
    <div
      data-message
      data-slot="thread-reply"
      data-streaming={animate ? "" : undefined}
      className="group/reply relative px-1 leading-relaxed has-[+[data-slot^=thread-]]:mb-2"
    >
      <ReplyFiles threadId={threadId} text={text}>
        <MarkdownReply text={text} streaming={streaming} />
      </ReplyFiles>
    </div>
  );
}

const taskIcons = { completed: CircleCheck, failed: CircleX, interrupted: CircleStop };
const taskColors = { completed: "text-success", failed: "text-danger", interrupted: undefined };

/** A message from another thread. It folds to one line, so the user's own messages stand out. */
function AgentMessage({
  message,
  sender: id,
  projectId,
}: {
  readonly message: Message;
  readonly sender: ThreadId;
  readonly projectId: ProjectId;
}) {
  const t = useMessages().threads;
  const [expanded, setExpanded] = useState(false);
  const sender = useAtomValue(threadsAtom(projectId), (state) =>
    AsyncResult.isSuccess(state) ? state.value.find((thread) => thread.id === id) : undefined,
  );
  const openThread = useOpenThread(projectId);
  const { status, text } = agentReport(message);
  const Icon = status ? taskIcons[status] : MessagesSquare;
  return (
    <div data-message className="flex flex-col items-end gap-1">
      <div
        className={cn(
          "max-w-4/5 rounded-2xl bg-bubble text-bubble-ink @max-[490px]:max-w-[94%]",
          expanded && "w-full",
        )}
      >
        <Pressable
          type="button"
          className="flex w-full items-center gap-1.5 rounded-2xl px-3 py-2 text-left text-sm"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon
            size={16}
            className={status ? taskColors[status] : "opacity-65"}
            aria-label={status ? t.taskStatus[status] : undefined}
          />
          <span className="max-w-1/2 shrink-0 truncate opacity-65">{sender?.title ?? t.agent}</span>
          <span className="min-w-0 flex-1 truncate">
            {firstLine(text) || (status && t.taskStatus[status])}
          </span>
          <ChevronDown
            size={14}
            className={cn("opacity-65 transition-transform", expanded && "rotate-180")}
          />
        </Pressable>
        {expanded && text && (
          <div className="max-h-96 overflow-auto px-3 pt-1 pb-3">
            <SentMessage projectId={projectId} text={text} />
          </div>
        )}
      </div>
      {expanded && (
        <div className="flex items-center gap-2 pr-1 text-xs text-muted">
          {sender && (
            <Button
              type="button"
              variant="link-muted"
              size="inline"
              title={t.openSender(id)}
              onClick={() => openThread(sender.id)}
            >
              {t.viewThread}
            </Button>
          )}
          {text && <CopyButton value={text} />}
        </div>
      )}
    </div>
  );
}

/** Marks a message at least twice as tall as its fold, so opening it always shows much more. */
function markTall(content: HTMLDivElement) {
  const measure = () => {
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    content.parentElement?.parentElement?.toggleAttribute(
      "data-tall",
      content.offsetHeight >= 22 * rem,
    );
  };
  // The timeline reads its height as soon as it renders, so fold before the first observation.
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(content);
  return () => observer.disconnect();
}

function FoldedMessage({ children }: { readonly children: ReactNode }) {
  const t = useMessages().threads;
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="group/fold">
      <div
        className={
          expanded
            ? undefined
            : "group-data-tall/fold:max-h-44 group-data-tall/fold:overflow-hidden group-data-tall/fold:fade-end-7 [--fade-inset:0px]"
        }
      >
        <div ref={markTall}>{children}</div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="mt-1.5 -mr-1 -mb-1 ml-auto hidden group-data-tall/fold:flex"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? t.showLess : t.showFullMessage}
      </Button>
    </div>
  );
}

function SentMessage({ projectId, text }: { projectId: ProjectId; text: string }) {
  return (
    <MarkdownMessage
      text={text}
      renderText={(part) =>
        part.includes("@") ? (
          <MentionText projectId={projectId} text={part} />
        ) : (
          <MessageText text={part} />
        )
      }
    />
  );
}

function MentionText({ projectId, text }: { projectId: ProjectId; text: string }) {
  const t = useMessages().threads;
  const threads = useAtomValue(threadsAtom(projectId), (state) =>
    AsyncResult.isSuccess(state) ? state.value : undefined,
  );
  const openThread = useOpenThread(projectId);
  const parts: ReactNode[] = [];
  let start = 0;
  for (const {
    index,
    length,
    threads: [thread],
  } of threadMentions(text, threads ?? [])) {
    if (!thread) continue;
    parts.push(
      <MessageText key={start} text={text.slice(start, index)} />,
      <ThreadMention
        key={index}
        title={t.openThread(thread.id)}
        onClick={() => openThread(thread.id)}
      >
        {text.slice(index, index + length)}
      </ThreadMention>,
    );
    start = index + length;
  }
  return [...parts, <MessageText key={start} text={text.slice(start)} />];
}

function UserMessage({ projectId, text }: { projectId: ProjectId; text: string }) {
  const t = useMessages().threads;
  // A message can hold only images or files, which show above this bubble.
  if (!text.trim()) return null;
  return (
    <div
      data-message
      className="group/message relative ml-auto w-fit max-w-4/5 rounded-xl rounded-br-xs bg-bubble px-3 py-2 text-bubble-ink @max-[490px]:max-w-[94%]"
    >
      <span className="sr-only">{t.you} </span>
      <FoldedMessage>
        <SentMessage projectId={projectId} text={text} />
      </FoldedMessage>
      <CopyButton
        value={text}
        className="absolute right-full bottom-1 mr-1 opacity-0 group-focus-within/message:opacity-100 group-hover/message:opacity-100"
      />
    </div>
  );
}

/** The scrolled part of a thread. Its end fades out behind the composer, whose height it leaves free. */
function Log(props: ComponentProps<"div">) {
  return (
    <div
      role="log"
      className="min-h-0 flex-1 scroll-pb-(--dock-height) overflow-y-auto overscroll-contain scrollbar-gutter-both fade-end-8 [--fade-inset:var(--gutter)]"
      {...props}
    />
  );
}

/** Its last line keeps the room of the pill, so nothing moves when the pill comes and goes. */
function Transcript(props: ComponentProps<"div">) {
  return (
    <div
      className="mx-auto w-[calc(100%-2*var(--gutter))] max-w-(--chat-width) space-y-4 pt-5 dock-room wrap-anywhere chat-compact:space-y-2.75 chat-compact:pt-3"
      {...props}
    />
  );
}

const noteClass =
  "flex items-baseline gap-1.75 text-sm text-pretty whitespace-pre-wrap *:[svg]:mt-0.5 *:[svg]:self-start";

/** A line about the turn, close to what it comes after. */
function Note({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-message
      className={cn(noteClass, "-mt-1.25 text-muted chat-compact:mt-0", className)}
      {...props}
    />
  );
}

/** The first message of a thread the server is creating, as the thread will show it. */
export function StartingThread({
  id,
  projectId,
}: {
  readonly id: DraftId;
  readonly projectId: ProjectId;
}) {
  const text = useAtomValue(draftMessage(id)) ?? "";
  const images = useAtomValue(draftImages(id));
  const files = useAtomValue(draftFiles(id));
  return (
    <Log>
      <Transcript>
        {images.length > 0 && <SendingImages images={images} />}
        {files?.length ? <TurnFiles files={files} /> : null}
        <UserMessage projectId={projectId} text={text} />
      </Transcript>
    </Log>
  );
}

const MessageRow = memo(function MessageRow({
  message,
  projectId,
  threadId,
}: {
  readonly message: StandaloneMessage;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
}) {
  const messages = useMessages();
  const stats = useAppearance().stats;
  const t = messages.threads;
  const { kind, text } = message;
  switch (kind) {
    case "user":
      if (message.senderThreadId)
        return (
          <AgentMessage message={message} sender={message.senderThreadId} projectId={projectId} />
        );
      return (
        <>
          {message.images?.length ? (
            <TurnImages threadId={threadId} images={message.images} />
          ) : null}
          {message.files?.length ? <TurnFiles files={message.files} /> : null}
          <UserMessage projectId={projectId} text={text} />
        </>
      );
    case "assistant":
      return <Reply threadId={threadId} text={text} />;
    case "usage":
      return stats ? (
        <Note>
          {message.usage
            ? t.turn + " · " + usageLabel(message.usage, messages)
            : text === "Turn usage"
              ? t.usage
              : text}
        </Note>
      ) : null;
    case "error": {
      const tool = failedTool(text);
      return (
        <details data-message className="text-muted">
          <summary className={cn(noteClass, "w-fit cursor-pointer")}>
            <CircleAlert size={15} />
            {tool ? t.toolFailed(tool) : messages.workspace.turnFailed}
            <ChevronRight size={13} className="in-[[open]>summary]:rotate-90" />
          </summary>
          <p className="mt-1 ml-6 text-sm whitespace-pre-wrap">{text}</p>
        </details>
      );
    }
    default:
      return text === "Build passed." ? (
        <Note className="text-success">
          <CircleCheck size={15} />
          {t.buildPassed}
        </Note>
      ) : (
        <Note>
          <Info size={15} aria-label={t.hub} />
          {noticeLabel(text, t)}
        </Note>
      );
  }
});
const historyPage = 80;

interface Place {
  /** The oldest message the server had sent. Another one makes the place meaningless. */
  readonly first: string | undefined;
  readonly older: ThreadHistory | undefined;
  readonly start: number;
  readonly top: number;
}
/** Where the user stopped reading a thread above its end, for when they come back to it. */
const places = new Map<ThreadId, Place>();
const nearBottom = (view: HTMLDivElement) =>
  view.scrollHeight - view.scrollTop - view.clientHeight < 60;

const History = memo(
  function History({
    messages,
    activeToolIds,
    projectId,
    threadId,
    older,
    start,
    end,
  }: {
    readonly messages: readonly Message[];
    readonly activeToolIds: readonly string[];
    readonly projectId: ProjectId;
    readonly threadId: ThreadId;
    readonly older: readonly Message[] | undefined;
    readonly start: number;
    readonly end: number;
  }) {
    const recent = messages.slice(start, end);
    return messageRows(older ? older.concat(recent) : recent).map((message) =>
      message.kind === "activity" ? (
        <ActivityGroup key={message.id} events={message.events} activeToolIds={activeToolIds} />
      ) : (
        <MessageRow projectId={projectId} threadId={threadId} key={message.id} message={message} />
      ),
    );
  },
  (previous, next) =>
    previous.older === next.older &&
    previous.activeToolIds.length === next.activeToolIds.length &&
    previous.activeToolIds.every((id, i) => id === next.activeToolIds[i]) &&
    previous.start === next.start &&
    previous.end === next.end &&
    previous.messages[previous.end - 1] === next.messages[next.end - 1],
);

export function Timeline({
  threadId,
  projectId,
  mode,
  working,
  pinnedRef,
}: {
  readonly mode: PermissionMode;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly working: boolean;
  readonly pinnedRef: RefObject<boolean>;
}) {
  const {
    threads: t,
    models: { modes },
  } = useMessages();
  const conversation = useAtomValue(conversationAtom(threadId), (state) =>
    AsyncResult.isSuccess(state) ? state.value : undefined,
  );
  const messages = conversation?.messages;
  const readHistory = useAtomSet(readHistoryAtom(threadId), { mode: "promiseExit" });
  const first = messages?.[0]?.id;
  const [place] = useState(() => {
    const saved = places.get(threadId);
    return saved?.first === first ? saved : undefined;
  });
  const [older, setOlder] = useState(place?.older);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const before = older ? older.before : conversation?.before;
  const latest = messages?.at(-1);
  const [messageAtOpen] = useState(latest);
  const [start, setStart] = useState(
    () => place?.start ?? Math.max(0, (messages?.length ?? 0) - historyPage),
  );
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const anchor = useRef<number | null>(null);
  useLayoutEffect(() => {
    const view = viewport.current;
    if (view && anchor.current !== null) {
      view.scrollTop = view.scrollHeight - anchor.current;
      anchor.current = null;
    }
  });
  const reveal = async (view: HTMLDivElement, all: boolean) => {
    if (loading) return;
    if (before && (all || !start)) {
      setLoading(true);
      setFailed(false);
      const result = await readHistory({ before, all });
      setLoading(false);
      if (Exit.isFailure(result)) {
        setFailed(true);
        return;
      }
      setOlder({
        before: result.value.before,
        messages: result.value.messages.concat(older?.messages ?? []),
      });
    }
    anchor.current = view.scrollHeight - view.scrollTop;
    setStart(all ? 0 : Math.max(0, start - historyPage));
  };
  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view || !content.current) return undefined;
    const dock = view.nextElementSibling;
    let restore = place?.top;
    if (place) pinnedRef.current = false;
    const resize = new ResizeObserver((entries) => {
      const size = entries.find((entry) => entry.target === dock)?.borderBoxSize[0];
      if (size) view.style.setProperty("--dock-height", size.blockSize + "px");
      // Before the first sizes the transcript lacks the room of the composer, and would be too short.
      if (restore !== undefined) {
        view.scrollTop = restore;
        restore = undefined;
      } else if (pinnedRef.current) view.scrollTop = view.scrollHeight;
    });
    const onToggle = ({ target }: Event) => {
      if (
        !(target instanceof HTMLDetailsElement) ||
        !target.closest('[data-slot="thread-activity"]')
      )
        return;
      if (target.open) target.scrollIntoView({ block: "nearest" });
      pinnedRef.current = nearBottom(view);
    };
    view.addEventListener("toggle", onToggle, true);
    if (dock) resize.observe(dock, { box: "border-box" });
    resize.observe(view);
    // Its padding holds the room of the pill.
    resize.observe(content.current, { box: "border-box" });
    return () => {
      view.removeEventListener("toggle", onToggle, true);
      resize.disconnect();
    };
  }, [place, pinnedRef]);
  return (
    <Log
      ref={viewport}
      onScroll={(event) => {
        const view = event.currentTarget;
        pinnedRef.current = nearBottom(view);
        if (pinnedRef.current) places.delete(threadId);
        else places.set(threadId, { first, older, start, top: view.scrollTop });
        if (
          (start || before) &&
          !failed &&
          !pinnedRef.current &&
          view.scrollTop < view.clientHeight
        ) {
          void reveal(view, false);
        }
      }}
    >
      <Transcript ref={content}>
        {messages && latest ? (
          <>
            {(start > 0 || before) && (
              <Button
                type="button"
                disabled={loading}
                onClick={() => {
                  if (viewport.current) void reveal(viewport.current, !failed);
                }}
              >
                {loading ? t.loadingMessages : failed ? t.retryMessages : t.showMessages}
              </Button>
            )}
            <History
              projectId={projectId}
              threadId={threadId}
              messages={messages}
              activeToolIds={working ? conversation.activeToolIds : []}
              older={older?.messages}
              start={start}
              end={latest.kind === "assistant" ? messages.length - 1 : messages.length}
            />
            {latest.kind === "assistant" && (
              <Reply
                key={latest.id}
                threadId={threadId}
                text={latest.text}
                streaming={working}
                animate={working && latest !== messageAtOpen}
              />
            )}
          </>
        ) : (
          <div className="px-1 leading-relaxed">
            <p>{t.empty}</p>
            <p className="text-xs text-muted">
              {modes[mode].label} · {modes[mode].description}
            </p>
          </div>
        )}
      </Transcript>
    </Log>
  );
}
