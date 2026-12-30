import { useMessages, type Messages } from "./i18n/runtime.ts";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  threadMentions,
  type Message,
  type PermissionMode,
  type ProjectId,
  type Provider,
  type ThreadHistory,
  type ThreadId,
  type TurnStartup,
} from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  Brain,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FilePenLine,
  FileText,
  GitBranch,
  Hammer,
  CircleHelp,
  CircleStop,
  CircleX,
  Info,
  MessagesSquare,
  Search,
  Terminal,
} from "./icons.tsx";
import { memo, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { conversationAtom, readHistoryAtom, threadsAtom } from "./atoms.ts";
import { draftFiles } from "./draftFiles.ts";
import { draftImages } from "./draftImages.ts";
import { type DraftId, draftMessage } from "./drafts.ts";
import { useOpenThread } from "./openThread.ts";
import { CopyButton, MarkdownMessage, MarkdownReply } from "./MarkdownReply.tsx";
import { MessageText } from "./FileChip.tsx";
import { ReplyFiles } from "./ReplyFiles.tsx";
import { TurnFiles } from "./ComposerImages.tsx";
import { SendingImages, TurnImages } from "./TurnImages.tsx";
import { ProviderMark } from "./ProviderControls.tsx";
import { useProviderNames } from "./providers.ts";
import {
  agentReport,
  describeActivity,
  firstLine,
  messageRows,
  noticeLabel,
  type ActionLabel,
  type StandaloneMessage,
} from "./threadRows.ts";
import { usageLabel } from "./threadUsage.ts";
import { useAppearance } from "./appearance.ts";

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

function ToolLabel({ kind, text, running }: ActionLabel & { running: boolean }) {
  const Icon = icons[kind];
  return (
    <>
      <Icon size={15} data-kind={kind} />
      <span className={running ? "tool-label running" : "tool-label"}>{text}</span>
    </>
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
  return <pre title={name}>{event.detail || name}</pre>;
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
          <summary>
            {label}
            <ChevronRight size={13} />
          </summary>
          <ToolDetail event={event} />
        </details>
      ) : (
        <div title={toolName(event, t)}>{label}</div>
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
  return (
    <details className="thread-activity" data-message={single ? "" : undefined}>
      <summary>
        <ToolLabel {...title} />
        {title.running && !single && (
          <span className="tool-count">{messages.threads.actionCount(count)}</span>
        )}
        {verdicts.length > 0 && (
          <span className="tool-verdicts">
            {messages.threads.playtests}
            {verdicts.map(({ kind, verdict, count: n }) => {
              const Icon = icons[kind];
              const label = messages.threads.verdict[verdict];
              return (
                <span key={kind} title={label}>
                  <Icon size={13} data-kind={kind} aria-label={label} />
                  {n}
                </span>
              );
            })}
          </span>
        )}
        <ChevronRight size={13} />
      </summary>
      {single ? (
        <ToolDetail event={single} />
      ) : (
        <ul>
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
    <div data-message data-streaming={animate ? "" : undefined} className="thread-reply">
      <ReplyFiles threadId={threadId} text={text}>
        <MarkdownReply text={text} streaming={streaming} />
      </ReplyFiles>
    </div>
  );
}

const taskIcons = { completed: CircleCheck, failed: CircleX, interrupted: CircleStop };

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
    <div data-message className="agent-message" data-open={expanded ? "" : undefined}>
      <div className="agent-message-bubble">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <Icon
            size={16}
            data-status={status}
            aria-label={status ? t.taskStatus[status] : undefined}
          />
          <span className="agent-message-sender">{sender?.title ?? t.agent}</span>
          <span className="min-w-0 flex-1 truncate">
            {firstLine(text) || (status && t.taskStatus[status])}
          </span>
          <ChevronDown size={14} />
        </button>
        {expanded && text && (
          <div className="agent-message-body">
            <SentMessage projectId={projectId} text={text} />
          </div>
        )}
      </div>
      {expanded && (
        <div className="agent-message-actions">
          {sender && (
            <button
              type="button"
              className="hover:underline"
              title={t.openSender(id)}
              onClick={() => openThread(sender.id)}
            >
              {t.viewThread}
            </button>
          )}
          {text && <CopyButton value={text} className="icon size-6" />}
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
    <div className="message-fold" data-open={expanded ? "" : undefined}>
      <div className="message-fold-view">
        <div ref={markTall}>{children}</div>
      </div>
      <button
        type="button"
        className="toolbar"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? t.showLess : t.showFullMessage}
      </button>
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
      <button
        key={index}
        type="button"
        className="thread-mention hover:underline"
        title={t.openThread(thread.id)}
        onClick={() => openThread(thread.id)}
      >
        {text.slice(index, index + length)}
      </button>,
    );
    start = index + length;
  }
  return [...parts, <MessageText key={start} text={text.slice(start)} />];
}

function UserMessage({ projectId, text }: { projectId: ProjectId; text: string }) {
  const t = useMessages().threads;
  return (
    <div
      data-message
      className="thread-user relative ml-auto w-fit max-w-4/5 rounded-2xl bg-bubble p-3 leading-relaxed text-bubble-ink"
    >
      <span className="sr-only">{t.you} </span>
      <FoldedMessage>
        <SentMessage projectId={projectId} text={text} />
      </FoldedMessage>
      <CopyButton value={text} className="thread-user-copy icon size-6" />
    </div>
  );
}

function StartupStatus({ step, provider }: { step: TurnStartup; provider: Provider }) {
  const t = useMessages().threads;
  const name = useProviderNames()[provider];
  return (
    <p className="thread-thinking" role="status">
      {step === "workspace" ? <GitBranch size={15} /> : <ProviderMark id={provider} size={15} />}
      <span className="tool-label running">
        {step === "workspace" ? t.preparingWorkspace : t.startingAgent(name)}
      </span>
    </p>
  );
}

/** The first message of a thread the server is creating, as the thread will show it. */
export function StartingThread({
  id,
  projectId,
  provider,
}: {
  readonly id: DraftId;
  readonly projectId: ProjectId;
  readonly provider: Provider;
}) {
  const text = useAtomValue(draftMessage(id)) ?? "";
  const images = useAtomValue(draftImages(id));
  const files = useAtomValue(draftFiles(id));
  return (
    <div role="log" className="thread-log min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="thread-transcript">
        {images.length > 0 && <SendingImages images={images} />}
        {files?.length ? <TurnFiles files={files} /> : null}
        <UserMessage projectId={projectId} text={text} />
        <StartupStatus step="workspace" provider={provider} />
      </div>
    </div>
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
        <p data-message className="thread-note">
          {message.usage
            ? t.turn + " · " + usageLabel(message.usage, messages)
            : text === "Turn usage"
              ? t.usage
              : text}
        </p>
      ) : null;
    case "cost":
      return null;
    case "error":
      return (
        <p data-message className="thread-note text-danger">
          <CircleAlert size={15} aria-label={t.error} />
          {text}
        </p>
      );
    default:
      return text === "Build passed." ? (
        <p data-message className="thread-note text-success">
          <CircleCheck size={15} />
          {t.buildPassed}
        </p>
      ) : (
        <p data-message className="thread-note">
          <Info size={15} aria-label={t.hub} />
          {noticeLabel(text, t)}
        </p>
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
  provider,
  mode,
  working,
  pinnedRef,
}: {
  readonly mode: PermissionMode;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly provider: Provider;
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
      if (!(target instanceof HTMLDetailsElement) || !target.closest(".thread-activity")) return;
      if (target.open) target.scrollIntoView({ block: "nearest" });
      pinnedRef.current = nearBottom(view);
    };
    view.addEventListener("toggle", onToggle, true);
    if (dock) resize.observe(dock, { box: "border-box" });
    resize.observe(view);
    resize.observe(content.current);
    return () => {
      view.removeEventListener("toggle", onToggle, true);
      resize.disconnect();
    };
  }, [place, pinnedRef]);
  return (
    <div
      role="log"
      ref={viewport}
      className="thread-log min-h-0 flex-1 overflow-y-auto overscroll-contain"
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
      <div ref={content} className="thread-transcript">
        {messages && latest ? (
          <>
            {(start > 0 || before) && (
              <button
                type="button"
                disabled={loading}
                className="secondary"
                onClick={() => {
                  if (viewport.current) void reveal(viewport.current, !failed);
                }}
              >
                {loading ? t.loadingMessages : failed ? t.retryMessages : t.showMessages}
              </button>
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
          <div className="thread-reply">
            <p>{t.empty}</p>
            <p className="text-xs text-muted">
              {modes[mode].label} · {modes[mode].description}
            </p>
          </div>
        )}
        {working &&
          !conversation?.activeToolIds.length &&
          (conversation?.startup ? (
            <StartupStatus step={conversation.startup} provider={provider} />
          ) : (
            <p className="thread-thinking" role="status">
              <Brain size={15} /> {t.thinking}
            </p>
          ))}
      </div>
    </div>
  );
}
