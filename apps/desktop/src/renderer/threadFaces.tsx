import { useAtom, useAtomValue } from "@effect/atom-react";
import type { Permission, Thread, ThreadId } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useEffect, useMemo, useState } from "react";
import { conversationAtom, respondAtom, threadActivityAtom } from "./atoms.ts";
import { useMessages, type Messages } from "./i18n/runtime.ts";
import { Bot, CircleCheck, FileDiff, ShieldQuestionMark, Terminal } from "./icons.tsx";
import { useProviderNames } from "./providers.ts";
import { Elapsed, type PillFace, PillSpinner } from "./StatusPill.tsx";
import { describeActivity } from "./threadRows.ts";

function permissionTitle(t: Messages["workspace"]["ask"], tool: string) {
  switch (tool) {
    case "Bash":
    case "PowerShell":
    case "Run command":
      return t.command;
    case "Edit":
    case "Write":
    case "NotebookEdit":
    case "Apply changes":
      return t.edit;
    default:
      return t.tool(tool.replace(/^mcp__.+?__/, "").replaceAll("_", " "));
  }
}

function Answers({
  permission,
  disabled,
  respond,
}: {
  readonly permission: Permission;
  readonly disabled: boolean;
  readonly respond: (allow: boolean) => void;
}) {
  const t = useMessages().workspace;
  return (
    <>
      <pre>{permission.description}</pre>
      <div className="pill-answers">
        {[false, true].map((allow) => (
          <button
            key={String(allow)}
            type="button"
            className={allow ? "primary" : "secondary"}
            disabled={disabled}
            onClick={() => respond(allow)}
          >
            {allow ? t.allow : t.deny}
          </button>
        ))}
      </div>
    </>
  );
}

export function usePermissionFace(
  permission: Permission | null,
  disabled: boolean,
  respond: (allow: boolean) => void,
): PillFace | undefined {
  const t = useMessages().workspace.ask;
  return permission
    ? {
        kind: "permission",
        key: permission.id,
        icon: <ShieldQuestionMark size={16} />,
        title: permissionTitle(t, permission.tool),
        detail: <Answers permission={permission} disabled={disabled} respond={respond} />,
      }
    : undefined;
}

/** A subagent's request. Its thread is in no list, so the thread it works for asks for it. */
function SubagentRequest({
  thread,
  onOpen,
}: {
  readonly thread: Thread;
  readonly onOpen: () => void;
}) {
  const messages = useMessages();
  const permission = useAtomValue(conversationAtom(thread.id), (result) =>
    AsyncResult.isSuccess(result) ? result.value.permission : null,
  );
  const [answer, respond] = useAtom(respondAtom(thread.id));
  return (
    <>
      <button
        type="button"
        className="pill-row"
        title={messages.threads.viewThread}
        onClick={onOpen}
      >
        <Bot size={15} />
        <span>{thread.title}</span>
      </button>
      {permission && (
        <Answers
          permission={permission}
          disabled={answer.waiting}
          respond={(allow) => respond({ requestId: permission.id, allow })}
        />
      )}
      {AsyncResult.isFailure(answer) && !answer.waiting && (
        <p role="alert">{messages.workspace.serverError}</p>
      )}
    </>
  );
}

export function useSubagentFace(
  subagents: readonly Thread[],
  open: (id: ThreadId) => void,
): PillFace | undefined {
  const t = useMessages().workspace.ask;
  const waiting = useAtomValue(threadActivityAtom, (result) =>
    AsyncResult.isSuccess(result)
      ? subagents.find(({ id, paused }) => !paused && result.value.threads[id] === "waiting")
      : undefined,
  );
  return (
    waiting && {
      kind: "subagent",
      key: waiting.id,
      icon: <ShieldQuestionMark size={16} />,
      title: t.subagent,
      detail: <SubagentRequest thread={waiting} onOpen={() => open(waiting.id)} />,
    }
  );
}

/** `value` once it held for `ms`, so that a run of short steps does not flicker. */
function useSettled(value: string | undefined, ms: number) {
  const [settled, setSettled] = useState<string>();
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

const FINISHED_MS = 12_000;

/** What the agent does now, then what its turn left, for a turn that ended under the user's eyes. */
export function useWorkFace(
  thread: Thread,
  subagents: readonly Thread[],
  actions: { readonly open: (id: ThreadId) => void; readonly changes: () => void },
): PillFace | undefined {
  const messages = useMessages();
  const t = messages.workspace;
  const name = useProviderNames()[thread.provider];
  const conversation = useAtomValue(conversationAtom(thread.id), (result) =>
    AsyncResult.isSuccess(result) ? result.value : undefined,
  );
  const busy = useAtomValue(threadActivityAtom, (result) =>
    AsyncResult.isSuccess(result)
      ? subagents.filter(({ id }) => result.value.threads[id] === "working")
      : [],
  );
  const running = !!conversation?.running;
  const [seen, setSeen] = useState({ running, finished: false });
  if (seen.running !== running) setSeen({ running, finished: !running });
  useEffect(() => {
    if (!seen.finished) return undefined;
    const timer = setTimeout(() => setSeen({ running: false, finished: false }), FINISHED_MS);
    return () => clearTimeout(timer);
  }, [seen]);

  const log = conversation?.messages;
  const turn = useMemo(
    () => log?.slice(log.findLastIndex(({ kind }) => kind === "user") + 1) ?? [],
    [log],
  );
  const activeIds = conversation?.activeToolIds;
  const tools = useMemo(
    () =>
      describeActivity(
        turn.filter(({ id }) => activeIds?.includes(id)),
        activeIds ?? [],
        messages,
      ).items,
    [turn, activeIds, messages],
  );
  const step = useSettled(tools.at(-1)?.text, 1_500);
  const files = new Set(turn.filter(({ kind }) => kind === "file").map(({ text }) => text)).size;
  const changed = files > 0 && (
    <button type="button" className="pill-row" onClick={actions.changes}>
      <FileDiff size={15} />
      <span>{t.filesChanged(files)}</span>
    </button>
  );
  if (!conversation || thread.paused) return undefined;
  if (running)
    return {
      kind: "working",
      key: "working",
      icon: <PillSpinner />,
      title:
        conversation.startup === "workspace"
          ? messages.threads.preparingWorkspace
          : conversation.startup === "agent"
            ? messages.threads.startingAgent(name)
            : (step ?? t.working),
      meta: conversation.startedAt !== undefined && <Elapsed since={conversation.startedAt} />,
      detail:
        tools.length || busy.length || changed ? (
          <>
            {tools.map(({ event, text }) => (
              <div key={event.id} className="pill-row" title={event.detail}>
                <Terminal size={15} />
                <span>{event.detail?.trim().split("\n")[0] || text}</span>
              </div>
            ))}
            {busy.map((agent) => (
              <button
                key={agent.id}
                type="button"
                className="pill-row"
                onClick={() => actions.open(agent.id)}
              >
                <Bot size={15} />
                <span>{agent.title}</span>
              </button>
            ))}
            {changed}
          </>
        ) : undefined,
    };
  const last = turn.at(-1);
  if (!seen.finished || last?.kind === "error" || last?.text === "Turn stopped.") return undefined;
  return {
    kind: "finished",
    key: "finished",
    icon: files ? <FileDiff size={16} /> : <CircleCheck size={16} />,
    title: files ? t.filesChanged(files) : t.done,
    ...(files && { open: actions.changes }),
  };
}
