import { messagesAtom, registry, type Messages } from "./i18n/runtime.ts";
import {
  worktreeSlug,
  type Message,
  type Thread,
  type ThreadId,
  type ThreadStatus,
} from "@rofoundry/contracts";

export function branchLabel(thread: Thread) {
  return thread.branch === "rofoundry/" + thread.id
    ? registry.get(messagesAtom).threads.worktree(worktreeSlug(thread.title))
    : thread.branch;
}

/** The subagents that work for a thread, including those that its subagents started. */
export function subagentsOf(id: ThreadId, threads: readonly Thread[]): readonly Thread[] {
  const children = threads.filter((thread) => thread.parentThreadId === id);
  return children.concat(...children.map((child) => subagentsOf(child.id, threads)));
}

/** A thread's status. The thread lists leave subagents out, so their thread answers for them. */
export function threadStatus(
  id: ThreadId,
  threads: readonly Thread[],
  statuses: Readonly<Record<ThreadId, ThreadStatus>>,
) {
  const agents = subagentsOf(id, threads);
  const active = (["waiting", "working"] as const).find(
    (status) => statuses[id] === status || agents.some((agent) => statuses[agent.id] === status),
  );
  return active ?? statuses[id];
}

export function threadDays(
  threads: readonly Thread[],
  query: string,
  now: Date,
  messages = registry.get(messagesAtom),
) {
  const t = messages.threads;
  const midnight = new Date(now);
  const today = midnight.setHours(0, 0, 0, 0);
  const yesterday = midnight.setDate(midnight.getDate() - 1);
  const filter = query.trim().toLocaleLowerCase(messages.tag);
  const groups = new Map<string, Thread[]>();
  for (let i = threads.length - 1; i >= 0; i--) {
    const thread = threads[i]!;
    if (filter && !thread.title.toLocaleLowerCase(messages.tag).includes(filter)) continue;
    const date = Date.parse(thread.createdAt);
    const label = date >= today ? t.today : date >= yesterday ? t.yesterday : t.earlier;
    const group = groups.get(label);
    if (group) group.push(thread);
    else groups.set(label, [thread]);
  }
  return groups;
}

export function threadAge(createdAt: string, now: Date, messages = registry.get(messagesAtom)) {
  const { age } = messages.threads;
  const minutes = Math.floor((now.getTime() - Date.parse(createdAt)) / 60_000);
  if (minutes < 1) return age.now;
  if (minutes < 60) return minutes + age.minute;
  if (minutes < 1440) return Math.floor(minutes / 60) + age.hour;
  return Math.floor(minutes / 1440).toLocaleString(messages.tag) + age.day;
}

// The hub writes these after a tool call returns, so they belong with the agent's work.
const toolNotice =
  /^(?:Playtest |Studio source SHA-256 |Build passed\.$|Asset staged for review\.$)/;

export function noticeLabel(text: string, t: Messages["threads"]) {
  switch (text) {
    case "Turn stopped.":
      return t.turnStopped;
    case unreadNotice:
      return t.unread;
    case "The server stopped before this turn finished.":
      return t.serverStopped;
    case "This turn is still running.":
      return t.running;
    case "Continuing the interrupted turn.":
      return t.continuing;
    case "Build passed.":
      return t.buildPassed;
    case "Asset staged for review.":
      return t.assetStaged;
  }
  const source = "Studio source SHA-256 ";
  if (text.startsWith(source)) return t.studioSource(text.slice(source.length));
  if (text.startsWith("Playtest ")) {
    const [scenario, ...details] = text.slice("Playtest ".length).split(" · ");
    const labels = details.map((detail) => {
      switch (detail) {
        case "phone":
        case "tablet":
          return t.device[detail];
        case "2 players":
          return t.twoPlayers;
        case "MP4 saved":
          return t.mp4Saved;
        case "PASS":
        case "FAIL":
        case "INCONCLUSIVE":
          return t.verdict[detail];
        default:
          return detail;
      }
    });
    return [t.playtest(scenario ?? ""), ...labels].join(" · ");
  }
  return text;
}

const taskStatuses = ["completed", "failed", "interrupted"] as const;
const taskReport = /^Delegated task (\S+) \[(\w+)\](?:\n([\s\S]*)|\. Use task_status with .*)?$/;

/** Splits the report the hub sends to a parent thread into the task's status and its text. */
export function agentReport({ text, senderThreadId }: Message) {
  const [, id, ending, body = ""] = taskReport.exec(text) ?? [];
  const status = taskStatuses.find((known) => known === ending);
  return status && id === senderThreadId ? { status, text: body } : { status: undefined, text };
}

/** The first line of a message as plain words, for a row that has space for one line. */
export function firstLine(text: string) {
  const line = text.split("\n").find((candidate) => candidate.trim()) ?? "";
  return line.trim().replaceAll(/^(?:#{1,6}|[-*>])\s+|\*\*|`/g, "");
}

const unreadNotice = "The agent did not read a message you sent during this turn.";

/** The message a turn ended with. The unread notice comes after it and says nothing about it. */
export function turnEnd(turn: readonly Message[]) {
  return turn.findLast(
    ({ kind, text }) =>
      kind === "assistant" || kind === "error" || (kind === "notice" && text !== unreadNotice),
  );
}

/** The Rofoundry tool that a message reports as failed. The agent goes on after it. */
export const failedTool = (text: string) => /^([\w-]+) failed: /.exec(text)?.[1];

type Activity = { id: string; kind: "activity"; events: Message[] };
export type StandaloneMessage = Message & { kind: Exclude<Message["kind"], "file" | "tool"> };

function isStandalone(message: Message): message is StandaloneMessage {
  return message.kind !== "file" && message.kind !== "tool";
}

function isToolNotice({ kind, text }: Message) {
  return kind === "notice" && toolNotice.test(text);
}

/** Folds everything the agent did between two messages into one row. */
export function messageRows(messages: readonly Message[]) {
  const rows: (StandaloneMessage | Activity)[] = [];
  for (const message of messages) {
    const last = rows.at(-1);
    if (last?.kind === "activity" && (!isStandalone(message) || isToolNotice(message)))
      last.events.push(message);
    else if (isStandalone(message)) rows.push(message);
    else rows.push({ id: message.id, kind: "activity", events: [message] });
  }
  return rows;
}

function fileName(path: string, fallback: string) {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return path.slice(separator + 1) || fallback;
}

function commandName(command: string, fallback: string) {
  const script = command.replace(
    /^.*?\b(?:pwsh|powershell|bash|zsh|sh|cmd)(?:\.exe)?["']?\s+(?:-\w+\s+)*?(?:-command|-lc|-c|\/c)\s+/i,
    "",
  );
  const [executable = ""] = script
    .trim()
    .replace(/^["'&\s]+/, "")
    .split(/[\s;"'|]+/, 1);
  return fileName(executable, fallback);
}

const verdictKinds = { PASS: "passed", FAIL: "failed", INCONCLUSIVE: "unclear" } as const;
type Verdict = keyof typeof verdictKinds;

const isVerdict = (text = ""): text is Verdict => Object.hasOwn(verdictKinds, text);

function playtestResult({ kind, text }: Message) {
  const [, run, verdict] =
    (kind === "notice" &&
      /^Playtest (.+?)(?: · MP4 saved)? · (PASS|FAIL|INCONCLUSIVE)$/.exec(text)) ||
    [];
  return run && isVerdict(verdict) ? { run, verdict } : undefined;
}

export type ActionLabel = {
  kind:
    | "command"
    | "file"
    | "read"
    | "edit"
    | "search"
    | "tool"
    | "notice"
    | (typeof verdictKinds)[Verdict];
  text: string;
};

function toolLabel(event: Message, running: boolean, threads: Messages["threads"]): ActionLabel {
  const t = threads.activity;
  if (event.kind === "notice") {
    const result = playtestResult(event);
    const kind = result
      ? verdictKinds[result.verdict]
      : event.text === "Build passed."
        ? "passed"
        : "notice";
    return { kind, text: noticeLabel(event.text, threads) };
  }
  if (event.kind === "file") return { kind: "file", text: t.changed(fileName(event.text, t.file)) };
  const detail = event.detail?.trim() ?? "";
  switch (event.text) {
    case "Bash":
    case "PowerShell":
    case "Run command":
      return {
        kind: "command",
        text: t.command(commandName(detail, t.commandFallback), running),
      };
    case "Read":
      return { kind: "read", text: t.read(fileName(detail, t.file), running) };
    case "Edit":
    case "Write":
    case "Edit files":
      return {
        kind: "edit",
        text: t.edit(event.text === "Edit files" ? t.files : fileName(detail, t.file), running),
      };
    case "ToolSearch":
    case "Glob":
    case "Grep": {
      const area = t.areas[event.text];
      return {
        kind: "search",
        text: t.search(area, detail, running),
      };
    }
    default: {
      const name = event.text.replace(/^mcp__.+?__/, "").replaceAll("_", " ");
      return { kind: "tool", text: t.call(name, running) };
    }
  }
}

export function describeActivity(
  events: readonly Message[],
  activeToolIds: readonly string[],
  messages = registry.get(messagesAtom),
) {
  const t = messages.threads.activity;
  const items = events.map((event) => {
    const running = activeToolIds.includes(event.id);
    return { event, running, ...toolLabel(event, running, messages.threads) };
  });
  const actions = items.filter(({ event }) => event.kind !== "notice");
  const count = actions.length;
  // An agent reruns a scenario until it passes, so only its last verdict counts here.
  const latest = new Map<string, Verdict>();
  for (const event of events) {
    const result = playtestResult(event);
    if (result) latest.set(result.run, result.verdict);
  }
  const verdicts = (["PASS", "FAIL", "INCONCLUSIVE"] as const).flatMap((verdict) => {
    const n = [...latest.values()].filter((value) => value === verdict).length;
    return n ? [{ kind: verdictKinds[verdict], verdict, count: n }] : [];
  });
  const live = items.findLast((item) => item.running);
  if (live || count === 1) return { items, count, verdicts, title: live ?? actions[0]! };
  const tally = (kind: ActionLabel["kind"]) => actions.filter((item) => item.kind === kind).length;
  const command = tally("command");
  const read = tally("read");
  const search = tally("search");
  const edit = tally("edit");
  const tool = tally("tool");
  const files = new Set(
    actions.filter(({ kind }) => kind === "file").map(({ event }) => event.text),
  ).size;
  const parts: string[] = [];
  if (command) parts.push(t.commands(command));
  if (files) parts.push(t.changes(files));
  let others = tool + (files ? 0 : edit);
  if (command && files) others += read + search;
  else {
    if (read) parts.push(t.reads(read));
    if (search) parts.push(t.searches(search));
  }
  if (others) parts.push(t.actions(others, parts.length > 0));
  const text = new Intl.ListFormat(messages.tag).format(parts);
  const kind = parts.length === 1 && !others ? actions.at(-1)!.kind : "tool";
  return {
    items,
    count,
    verdicts,
    title: { kind, text: text.charAt(0).toUpperCase() + text.slice(1), running: false },
  };
}
