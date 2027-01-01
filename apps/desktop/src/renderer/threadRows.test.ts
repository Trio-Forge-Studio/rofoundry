import {
  type Message,
  ProjectId,
  ThreadId,
  type Thread,
  type ThreadState,
} from "@rofoundry/contracts";
import { expect, it } from "vitest";

import {
  agentReport,
  describeActivity,
  branchLabel,
  failedTool,
  firstLine,
  lastActive,
  listedAs,
  messageRows,
  promptTarget,
  shellScript,
  requestText,
  shownRows,
  stepOrder,
  threadAge,
  threadSections,
  threadState,
  turnEnd,
} from "./threadRows.ts";

it.each([
  ["Fix the underwater shell counter and add a timer", "fix-the-underwater-shell-counter"],
  ["界".repeat(100), "界".repeat(32)],
])("provides a safe legacy label for %s", (title, slug) => {
  const row = thread(title, new Date());
  expect(branchLabel({ ...row, branch: "rofoundry/" + row.id })).toBe("Worktree · " + slug);
});

it("labels only the thread's legacy UUID branch using its title", () => {
  const row = thread("Build / Café: 東京 🧱", new Date());
  expect(branchLabel({ ...row, branch: "rofoundry/" + row.id })).toBe("Worktree · build-café-東京");
  expect(branchLabel({ ...row, branch: "rofoundry/build-2" })).toBe("rofoundry/build-2");
  expect(branchLabel(row)).toBe("main");
});

function thread(title: string, createdAt: Date): Thread {
  return {
    id: ThreadId.make(crypto.randomUUID()),
    projectId: ProjectId.make("game"),
    title,
    provider: "claude",
    defaultModel: null,
    folder: "game",
    branch: "main",
    baseCommit: "abc",
    createdAt: createdAt.toISOString(),
  };
}

it("lists what needs the user first, then what works, then the rest by latest activity", () => {
  const at = (minute: number) => new Date(2026, 11, 12, 9, minute);
  const active = (row: Thread, minute: number) => ({ ...row, activeAt: at(minute).toISOString() });
  const [ask, laterEnd, end, busy, parent, held, old, pin, recent] = [
    active(thread("Ask", at(0)), 1),
    active(thread("Later end", at(0)), 9),
    active(thread("End", at(0)), 8),
    active(thread("Busy", at(0)), 2),
    active(thread("Parent", at(0)), 3),
    { ...active(thread("Paused", at(0)), 4), paused: true },
    thread("Never used", at(0)),
    active(thread("Pinned", at(0)), 1),
    active(thread("Recent", at(0)), 7),
  ] as const;
  const child = { ...thread("Child", at(0)), parentThreadId: parent.id };
  const listed = [recent, end, old, busy, pin, held, laterEnd, ask, parent];
  const tool = { name: "Bash", detail: "wally install" };
  const sections = threadSections(
    listed,
    [...listed, child],
    {
      [ask.id]: { status: "waiting", tool },
      [laterEnd.id]: { status: "done", files: 3 },
      [end.id]: { status: "failed" },
      [busy.id]: { status: "working" },
      [parent.id]: { status: "done" },
      [child.id]: { status: "working" },
      [held.id]: { status: "done" },
    },
    (id) => id === pin.id,
  );
  expect(sections.map(({ id, rows }) => [id, rows.map((row) => row.thread.title)])).toEqual([
    ["needsYou", ["Ask", "Later end", "End"]],
    ["working", ["Parent", "Busy"]],
    ["settled", ["Pinned", "Recent", "Paused", "Never used"]],
  ]);
  expect(sections[0]?.rows[0]?.state?.tool).toEqual(tool);
  expect(threadSections([], [], {}, () => false)).toEqual([]);
  const shown = (folded: boolean, current: Thread) =>
    sections.map((section) => shownRows(section, folded, current.id).length);
  expect(shown(false, ask)).toEqual([3, 2, 4]);
  expect(shown(true, ask)).toEqual([3, 2, 0]);
  expect(shown(true, recent)).toEqual([3, 2, 1]);
});

it("sends a prompt to its thread until that settles, then to the draft on screen", () => {
  const row = thread("Knight", new Date());
  const child = { ...thread("Child", new Date()), parentThreadId: row.id };
  const threads = [row, child];
  const draft = "draft:game:1";
  expect(promptTarget(row, draft, threads, { [row.id]: { status: "done" } })).toBe(row.id);
  expect(promptTarget(row, undefined, threads, { [child.id]: { status: "working" } })).toBe(row.id);
  expect(promptTarget(row, draft, threads, {})).toBe(draft);
  expect(promptTarget(row, undefined, threads, {})).toBeUndefined();
  expect(promptTarget(undefined, draft, threads, {})).toBe(draft);
});

it("keeps the threads that needed the user in place while stepping through them", () => {
  const id = () => thread("Thread", new Date()).id;
  const [a, b, c, late, old] = [id(), id(), id(), id(), id()];
  const draft = "draft:p:1";
  // A settled when it opened, and another thread ended meanwhile.
  const rows = [late, b, c, a, old];
  expect(stepOrder([draft], rows, [a, b, c], a)).toEqual([draft, a, b, c, late, old]);
  expect(stepOrder([draft], rows, [a, b, c], old)).toEqual([draft, ...rows]);
});

it.each([
  [{ name: "Bash", detail: "/bin/bash -lc 'wally install'" }, "wally install"],
  [{ name: "Edit", detail: "src/Main.luau" }, "src/Main.luau"],
  [{ name: "Apply changes", detail: "[" }, "Editing files"],
  [{ name: "mcp__rofoundry__run_playtest", detail: "{" }, "run playtest"],
  [{ name: "playtest", detail: "{}" }, "playtest"],
])("says what a thread asks for with %o", (tool, text) => {
  expect(requestText(tool)).toBe(text);
});

it("dates a thread by its last turn, or by its creation before the first one", () => {
  const created = thread("Lobby", new Date(2026, 11, 12, 9, 0));
  const now = new Date(2026, 11, 12, 9, 10);
  expect(threadAge(lastActive(created), now)).toBe("10m");
  expect(threadAge(lastActive({ ...created, activeAt: now.toISOString() }), now)).toBe("now");
});

it("shows a subagent as the listed thread that it works for", () => {
  const parent = thread("Parent", new Date());
  const child = { ...thread("Child", new Date()), parentThreadId: parent.id };
  const grandchild = { ...thread("Grandchild", new Date()), parentThreadId: child.id };
  const threads = [parent, child, grandchild];
  expect(listedAs(grandchild.id, threads)).toBe(parent.id);
  expect(listedAs(parent.id, threads)).toBe(parent.id);
  expect(listedAs("draft:game", threads)).toBe("draft:game");
});

it("keeps all tool calls in order and counts repeated edits to a file only once", () => {
  const edits = [
    { id: "1", kind: "tool", text: "Write" },
    { id: "2", kind: "file", text: "src/config.ts" },
    { id: "3", kind: "tool", text: "Edit" },
    { id: "4", kind: "file", text: "src/config.ts" },
  ] as const;
  const failure = { id: "5", kind: "error", text: "Denied" } as const;
  const retry = { id: "6", kind: "tool", text: "Edit" } as const;
  const response = { id: "7", kind: "assistant", text: "Done" } as const;
  expect(messageRows([...edits, failure, retry, response])).toEqual([
    { id: "1", kind: "activity", events: edits },
    failure,
    { id: "6", kind: "activity", events: [retry] },
    response,
  ]);
  expect(describeActivity(edits, []).title.text).toBe("Changed 1 file");
  expect(describeActivity([retry], []).title.text).toBe("Requested edits to file");
});

it("folds tool results into the work and keeps the last verdict of each playtest", () => {
  const call = { kind: "tool", text: "mcp__rofoundry__playtest" } as const;
  const notice = (id: string, text: string) => ({ id, kind: "notice", text }) as const;
  const work = [
    { id: "1", ...call },
    notice("2", "Playtest duo · 2 players · FAIL"),
    notice("3", "Playtest loop · INCONCLUSIVE"),
    notice("4", "Build passed."),
    { id: "5", ...call },
    notice("6", "Playtest duo · 2 players · MP4 saved · PASS"),
    notice("7", "Playtest duo · FAIL"),
  ] as const;
  const stopped = notice("8", "Turn stopped.");
  expect(messageRows([...work, stopped])).toEqual([
    { id: "1", kind: "activity", events: work },
    stopped,
  ]);
  const { title, count, verdicts, items } = describeActivity(work, []);
  expect(title.text).toBe("Performed 2 actions");
  expect(count).toBe(2);
  expect(verdicts.map(({ verdict, count: n }) => [verdict, n])).toEqual([
    ["PASS", 1],
    ["FAIL", 1],
    ["INCONCLUSIVE", 1],
  ]);
  expect(items.map(({ kind }) => kind)).toEqual([
    "tool",
    "failed",
    "unclear",
    "passed",
    "tool",
    "passed",
    "failed",
  ]);
});

it("shows a tool result alone when no work precedes it", () => {
  const verdict = { id: "2", kind: "notice", text: "Playtest boot · PASS" } as const;
  const reply = { id: "1", kind: "assistant", text: "Testing" } as const;
  expect(messageRows([reply, verdict])).toEqual([reply, verdict]);
});

it("summarizes reads and searches even when older tool calls lack arguments", () => {
  const events = [
    "ToolSearch",
    "Glob",
    "mcp__rofoundry__orchestrator_capabilities",
    "Read",
    "Read",
  ].map((text, index) => ({ id: String(index), kind: "tool" as const, text }));
  expect(describeActivity(events, []).title.text).toBe(
    "Read 2 files, ran 2 searches, and performed 1 other action",
  );
});

it("uses the last still-running call and then summarizes the finished work", () => {
  const commands = Array.from(
    { length: 7 },
    (_, i) => ({ id: String(i), kind: "tool", text: "Bash", detail: "git status" }) as const,
  );
  const events = [
    ...commands,
    { id: "read", kind: "tool", text: "Read", detail: "D:\\game\\src\\counter.ts" },
    { id: "edit", kind: "tool", text: "Edit files" },
    { id: "a", kind: "file", text: "src/counter.ts" },
    { id: "b", kind: "file", text: "src/config.ts" },
    { id: "search", kind: "tool", text: "ToolSearch" },
  ] as const;
  expect(describeActivity(events, ["0", "read"]).title.text).toBe("Reading counter.ts");
  expect(describeActivity(events, ["0"]).title.text).toBe("Running git");
  expect(describeActivity(events, []).title.text).toBe(
    "Ran 7 commands, changed 2 files, and performed 2 other actions",
  );
});

it.each([
  [
    "Run command",
    '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command "Resolve-Path ."',
    "Running Resolve-Path",
    "Ran Resolve-Path",
  ],
  ["Bash", "bash -lc 'ls src'", "Running ls", "Ran ls"],
  ["PowerShell", '& "C:\\tools/bin\\rg.exe" src | sort', "Running rg.exe", "Ran rg.exe"],
  ["Bash", "/bin/ arg", "Running command", "Ran command"],
  ["Read", "src/counter.ts", "Reading counter.ts", "Read counter.ts"],
  ["Read", " src/ ", "Reading file", "Read file"],
  ["Edit", " D:\\game/src/init.ts ", "Editing init.ts", "Requested edits to init.ts"],
  ["Edit files", "src/init.ts", "Editing files", "Requested edits to files"],
  ["Glob", "**/*.ts", "Searching files for **/*.ts", "Searched files for **/*.ts"],
  ["ToolSearch", "", "Searching tools", "Searched tools"],
  ["mcp__rofoundry__studio_query", "", "Calling studio query", "Called studio query"],
])("labels active and completed %s calls", (text, detail, live, past) => {
  const events = [{ id: "call", kind: "tool", text, detail }] as const;
  expect(describeActivity(events, ["call"]).title).toMatchObject({ text: live, running: true });
  expect(describeActivity(events, ["other"]).title).toMatchObject({ text: past, running: false });
});

it("preserves spaces in changed file names", () => {
  const events = [{ id: "change", kind: "file", text: "src/init.ts " }] as const;
  expect(describeActivity(events, []).title.text).toBe("Changed init.ts ");
});

it("reads the status of a task report only from the thread that ran the task", () => {
  const senderThreadId = ThreadId.make(crypto.randomUUID());
  const report = (text: string) => agentReport({ id: "1", kind: "user", text, senderThreadId });
  const label = "Delegated task " + senderThreadId;
  expect(report(label + " [completed]\n## Done\n\nAll clear")).toEqual({
    status: "completed",
    text: "## Done\n\nAll clear",
  });
  expect(report(label + " [interrupted]")).toEqual({ status: "interrupted", text: "" });
  expect(
    report(
      `${label} [failed]. Use task_status with threadId ${senderThreadId} to read the full result.`,
    ),
  ).toEqual({ status: "failed", text: "" });
  for (const text of ["Check the nest", `Delegated task ${crypto.randomUUID()} [completed]\nHi`])
    expect(report(text)).toEqual({ status: undefined, text });
});

it.each([
  ["\n## What **changed**\n\nText", "What changed"],
  ["- Run `build` for snake_case * 2", "Run build for snake_case * 2"],
  ["", ""],
])("shows the first line of %j as plain words", (text, line) => {
  expect(firstLine(text)).toBe(line);
});

it("shows on a thread what its hidden subagents need or do", () => {
  const parent = thread("Parent", new Date());
  const child = { ...thread("Child", new Date()), parentThreadId: parent.id };
  const grandchild = { ...thread("Grandchild", new Date()), parentThreadId: child.id };
  const peer = thread("Peer", new Date());
  const threads = [parent, child, grandchild, peer];
  const status = (states: Parameters<typeof threadState>[2], row: Thread = parent) =>
    threadState(row, threads, states)?.status;
  const working: ThreadState = { status: "working" };
  const waiting: ThreadState = { status: "waiting" };
  const done: ThreadState = { status: "done" };
  const failed: ThreadState = { status: "failed" };
  expect(status({ [parent.id]: working, [grandchild.id]: waiting })).toBe("waiting");
  expect(status({ [parent.id]: done, [child.id]: working })).toBe("working");
  expect(status({ [parent.id]: done, [child.id]: failed, [peer.id]: waiting })).toBe("done");
  expect(status({ [parent.id]: working }, { ...parent, paused: true })).toBeUndefined();
});

it("reads how a turn ended past the notice about a message the agent did not read", () => {
  const say = (kind: Message["kind"], text: string): Message => ({ id: text, kind, text });
  const unread = say("notice", "The agent did not read a message you sent during this turn.");
  const error = say("error", "The agent lost its connection.");
  const reply = say("assistant", "Done.");
  expect(turnEnd([reply, error, unread])).toBe(error);
  expect(turnEnd([say("error", "build failed: {}"), reply, say("file", "a.luau")])).toBe(reply);
  expect(turnEnd([])).toBeUndefined();
});

it("tells a failed tool from an error that stopped the agent", () => {
  expect(failedTool('build failed: {"reason":"syntax"}')).toBe("build");
  expect(failedTool("The turn failed: no network")).toBeUndefined();
});

it.each([
  [
    String.raw`"C:\\Apps\\pwsh.exe" -Command 'Get-Content AGENTS.md; ls'`,
    "Get-Content AGENTS.md; ls",
  ],
  [`"C:/Apps/pwsh.exe" -Command 'Get-Content AGENTS.md; Get-Chi`, "Get-Content AGENTS.md; Get-Chi"],
  ["/bin/bash -lc 'wally install'", "wally install"],
  ["wally install", "wally install"],
  ['"C:/tools/git.exe" status', '"C:/tools/git.exe" status'],
  ["rm -rf build/ && bash -c 'ls'", "rm -rf build/ && bash -c 'ls'"],
  [`"C:/Program Files/PowerShell/7/pwsh.exe" -NoProfile -Command "ls"`, "ls"],
])("reads %s without the shell around it", (command, script) => {
  expect(shellScript(command)).toBe(script);
});
