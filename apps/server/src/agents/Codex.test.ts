import { expect, it, vi } from "vitest";
import type { AgentEvent, AgentInput, Steer } from "./Agent.ts";
import { exchange } from "./Codex.ts";

const post = vi.hoisted(() => vi.fn());
vi.mock("../mcp/GatewayClient.ts", () => ({ post }));

const threadId = "session-one",
  turnId = "turn-one";
const session = {
  thread: { id: threadId },
  sandbox: { type: "readOnly" },
  approvalPolicy: "untrusted",
  approvalsReviewer: "user",
};
const startup = [
  { id: 1, result: {} },
  { id: 4, result: { config: { mcp_servers: { unrelated: {} } } } },
  { id: 2, result: session },
  { id: 5, result: { data: [{ runtimeStatus: "disabled" }] } },
  { id: 3, result: { turn: { id: turnId } } },
];
const done = {
  method: "turn/completed",
  params: { threadId, turn: { id: turnId, status: "completed" } },
};
const notify = (method: string, params: object) => ({
  method,
  params: { threadId, turnId, ...params },
});
const token = "thread-secret";
function fixture() {
  const controller = new AbortController();
  const events: AgentEvent[] = [];
  const sent: unknown[] = [];
  const ask = vi.fn(async () => true);
  const input: AgentInput = {
    folder: "C:\\worktree",
    mcp: { url: "http://127.0.0.1:1234/mcp", token },
    model: "test-model",
    prompt: "Change the game",
    effort: "high",
    fast: true,
    signal: controller.signal,
    ask,
    onEvent: (e) => events.push(e),
  };
  post
    .mockReset()
    .mockResolvedValueOnce(
      JSON.stringify({
        result: {
          tools: [{ name: "build", description: "Build", inputSchema: { type: "object" } }],
        },
      }),
    )
    .mockResolvedValueOnce(
      JSON.stringify({ result: { content: [{ type: "text", text: "Built" }] } }),
    );
  const stream = (lines: AsyncIterable<string>, patch: Partial<AgentInput> = {}) =>
    exchange({ ...input, ...patch }, controller.signal, lines, (message) => sent.push(message));
  const run = (frames: unknown[], patch: Partial<AgentInput> = {}) =>
    stream(
      (async function* () {
        for (const frame of frames) yield JSON.stringify(frame);
      })(),
      patch,
    );
  return { events, sent, ask, run, stream, controller };
}
it("finishes a failed command without replaying it or its output", async () => {
  const { events, run } = fixture();
  const command = 'powershell.exe -Command "Resolve-Path ."';
  const item = { id: "cmd", type: "commandExecution", command };
  await run([
    ...startup,
    notify("item/started", { item }),
    notify("item/completed", { item: { ...item, status: "failed", aggregatedOutput: token } }),
    done,
  ]);
  expect(events).toEqual([
    { type: "ready" },
    { type: "session", sessionId: threadId },
    { type: "tool", tool: "Run command", id: "cmd", detail: command },
    { type: "toolCompleted", id: "cmd" },
  ]);
});

it("does not report a session until Codex accepts the prompt", async () => {
  const { run, events } = fixture();
  await expect(run([...startup.slice(0, -1), { id: 3, error: {} }])).rejects.toThrow("rejected");
  expect(events).toEqual([]);
});

it("binds tools to the active turn and streams without replaying the completed item", async () => {
  const { events, sent, ask, run } = fixture();
  const call = notify("item/tool/call", { tool: "build", arguments: {} });
  await run([
    ...startup,
    { id: 11, ...notify("item/tool/call", { tool: "build", threadId: "other" }) },
    { id: 12, ...call },
    notify("item/agentMessage/delta", { itemId: "m", delta: "Hey " + token.slice(0, 3) }),
    notify("item/agentMessage/delta", { itemId: "m", delta: token.slice(3) }),
    notify("item/completed", { item: { id: "m", type: "agentMessage", text: "Hey " + token } }),
    notify("item/completed", {
      item: { id: "e", type: "fileChange", status: "completed", changes: [{ path: "file.ts" }] },
    }),
    done,
  ]);
  expect(events).toEqual([
    { type: "ready" },
    { type: "session", sessionId: threadId },
    { type: "text", text: "Hey " },
    { type: "text", text: "[redacted]" },
    { type: "file", path: "file.ts", id: "e" },
    { type: "toolCompleted", id: "e" },
  ]);
  expect(ask).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledTimes(2);
  expect(sent).toContainEqual(
    expect.objectContaining({
      method: "thread/start",
      params: expect.objectContaining({
        config: { "mcp_servers.unrelated.enabled": false },
        dynamicTools: [expect.objectContaining({ name: "build" })],
      }),
    }),
  );
  expect(sent).toContainEqual(
    expect.objectContaining({
      method: "turn/start",
      params: expect.objectContaining({
        model: "test-model",
        serviceTier: "priority",
        effort: "high",
      }),
    }),
  );
  expect(sent).toContainEqual({
    id: 12,
    result: { success: true, contentItems: [{ type: "inputText", text: "Built" }] },
  });
  expect(sent).toContainEqual({ id: 11, error: expect.anything() });
  expect(JSON.stringify(sent)).not.toContain(token);
});
it("resumes the same thread, denies tools and commands, and refuses unknown approvals", async () => {
  const { run, ask, sent } = fixture();
  ask.mockResolvedValue(false);
  await run(
    [
      ...startup,
      { id: 20, ...notify("item/tool/call", { tool: "build" }) },
      { id: 21, ...notify("item/commandExecution/requestApproval", { command: "run" }) },
      { id: 22, ...notify("unknown", {}) },
      done,
    ],
    { sessionId: threadId },
  );
  expect(sent).toContainEqual(
    expect.objectContaining({
      method: "thread/resume",
      params: expect.objectContaining({ threadId }),
    }),
  );
  expect(sent).toContainEqual({ id: 21, result: { decision: "decline" } });
  expect(sent).toContainEqual({ id: 22, error: expect.anything() });
  expect(post).toHaveBeenCalledOnce();
});
it("lets a tool that only reads the project run without approval", async () => {
  const { run, ask, sent } = fixture();
  ask.mockResolvedValue(false);
  post.mockReset();
  const schema = { description: "", inputSchema: { type: "object" } };
  for (const result of [
    { tools: [{ name: "art_list", ...schema }] },
    { content: [{ type: "text", text: "No assets" }] },
  ])
    post.mockResolvedValueOnce(JSON.stringify({ result }));
  await run([...startup, { id: 20, ...notify("item/tool/call", { tool: "art_list" }) }, done]);
  expect(ask).not.toHaveBeenCalled();
  expect(sent).toContainEqual({
    id: 20,
    result: { success: true, contentItems: [{ type: "inputText", text: "No assets" }] },
  });
});
it("stops before the model request when the provider cannot isolate this thread", async () => {
  const { run, sent } = fixture();
  await expect(
    run([...startup.slice(0, 3), { id: 5, result: { data: [{ runtimeStatus: "ready" }] } }]),
  ).rejects.toThrow("isolate");
  const resumed = fixture();
  await expect(resumed.run(startup, { sessionId: "different" })).rejects.toThrow(
    "unexpected session",
  );
  expect(JSON.stringify(resumed.sent)).not.toContain("turn/start");
  expect(JSON.stringify(sent)).not.toContain("turn/start");
});
it("sends attached images to Codex as data URLs after the prompt", async () => {
  const { run, sent } = fixture();
  await run([...startup, done], { images: [{ mimeType: "image/png", data: "aW1hZ2U=" }] });
  expect(sent).toContainEqual(
    expect.objectContaining({
      method: "turn/start",
      params: expect.objectContaining({
        input: [
          { type: "text", text: "Change the game", text_elements: [] },
          { type: "image", url: "data:image/png;base64,aW1hZ2U=" },
        ],
      }),
    }),
  );
});
it("cancellation during approval never invokes the tool", async () => {
  const { run, ask, controller } = fixture();
  ask.mockImplementation(async () => {
    controller.abort();
    return true;
  });
  await expect(
    run([...startup, { id: 31, ...notify("item/tool/call", { tool: "build" }) }]),
  ).rejects.toThrow();
  expect(post).toHaveBeenCalledOnce();
});

it("counts each model response once, excluding cached input from fresh input and ignoring other turns", async () => {
  const { run, events } = fixture();
  const usage = (totalTokens: number, owner = turnId) =>
    notify("thread/tokenUsage/updated", {
      turnId: owner,
      tokenUsage: {
        total: { totalTokens },
        last: {
          inputTokens: 20,
          cachedInputTokens: 12,
          cacheWriteInputTokens: 3,
          outputTokens: 4,
          reasoningOutputTokens: 2,
        },
      },
    });
  await run([...startup, usage(200, "old"), usage(224), usage(224), usage(248), usage(224), done]);
  expect(events.at(-1)).toEqual({
    type: "usage",
    usage: { input: 10, cached: 24, written: 6, output: 8 },
  });
  expect(events.filter((e) => e.type === "usage")).toHaveLength(1);
});

for (const resume of [false, true]) {
  it.each([
    ["acceptEdits", "workspace-write", "workspaceWrite", "untrusted", "user"],
    ["auto", "read-only", "readOnly", "untrusted", "auto_review"],
    ["full", "danger-full-access", "dangerFullAccess", "never", "user"],
  ] as const)(
    `${resume ? "resume" : "start"} applies %s and keeps approvals bound to the turn`,
    async (mode, sandbox, type, approvalPolicy, approvalsReviewer) => {
      const { run, ask, sent } = fixture();
      ask.mockResolvedValue(false);
      await run(
        [
          ...startup.slice(0, 2),
          { id: 2, result: { ...session, sandbox: { type }, approvalPolicy, approvalsReviewer } },
          ...startup.slice(3),
          { id: 21, ...notify("item/commandExecution/requestApproval", { command: "run" }) },
          { id: 22, ...notify("item/tool/call", { tool: "build" }) },
          { id: 23, ...notify("item/tool/call", { tool: "unknown" }) },
          done,
        ],
        { mode, effort: "persistent", ...(resume && { sessionId: threadId }) },
      );
      expect(sent).toContainEqual(
        expect.objectContaining({
          method: resume ? "thread/resume" : "thread/start",
          params: expect.objectContaining({ sandbox, approvalPolicy, approvalsReviewer }),
        }),
      );
      expect(sent).toContainEqual(
        expect.objectContaining({
          method: "turn/start",
          params: expect.objectContaining({ effort: "persistent" }),
        }),
      );
      expect(sent).toContainEqual({
        id: 21,
        result: { decision: mode === "full" ? "accept" : "decline" },
      });
      expect(ask).toHaveBeenCalledTimes(mode === "full" ? 0 : 2);
      expect(post).toHaveBeenCalledTimes(mode === "full" ? 2 : 1);
    },
  );
}

it("falls back to supervised before sending the prompt when auto review is unavailable", async () => {
  const { run, sent } = fixture();
  await run(
    [
      ...startup.slice(0, 2),
      { id: 2, error: { message: "unsupported reviewer" } },
      ...startup.slice(2),
      done,
    ],
    { mode: "auto" },
  );
  expect(sent).toContainEqual(
    expect.objectContaining({
      method: "thread/start",
      params: expect.objectContaining({
        approvalsReviewer: "user",
        approvalPolicy: "untrusted",
        sandbox: "read-only",
      }),
    }),
  );
  expect(JSON.stringify(sent).match(/turn\/start/g)).toHaveLength(1);
});

it.each(["auto", "acceptEdits"] as const)(
  "keeps asking when Codex only grants supervised access for %s",
  async (mode) => {
    const { run, ask, sent } = fixture();
    ask.mockResolvedValue(false);
    await run(
      [
        ...startup,
        notify("item/started", {
          item: { id: "patch", type: "fileChange", changes: [{ path: "game.ts" }] },
        }),
        { id: 8, ...notify("item/fileChange/requestApproval", { itemId: "patch" }) },
        done,
      ],
      { mode },
    );
    expect(ask).toHaveBeenCalledOnce();
    expect(sent).toContainEqual({ id: 8, result: { decision: "decline" } });
  },
);

it("rejects a stale full-access sandbox on a supervised resume", async () => {
  const { run, sent } = fixture();
  await expect(
    run(
      [
        ...startup.slice(0, 2),
        { id: 2, result: { ...session, sandbox: { type: "dangerFullAccess" } } },
      ],
      { mode: "ask", sessionId: threadId },
    ),
  ).rejects.toThrow("permissions");
  expect(JSON.stringify(sent)).not.toContain("turn/start");
});

it("samples only the completed Codex turn and ignores subsequent turn events", async () => {
  const { run, sent, events, controller, ask } = fixture();
  const publish = vi.fn();
  await run(
    [
      ...startup,
      done,
      { id: 8, ...notify("item/tool/call", { tool: "build" }) },
      { id: 6, result: { sourceTurnId: turnId, text: "Check " + token } },
    ],
    { suggestion: { signal: controller.signal, publish } },
  );
  expect(sent.at(-2)).toMatchObject({
    method: "thread/sample",
    params: { threadId, expectedTurnId: turnId, effort: "low", disableMcp: true },
  });
  expect(sent.at(-1)).toMatchObject({ id: 8, error: { code: -32601 } });
  expect(publish).toHaveBeenCalledExactlyOnceWith("Check [redacted]");
  expect(ask).not.toHaveBeenCalled();
  expect(events).toEqual([{ type: "ready" }, { type: "session", sessionId: threadId }]);
});

it("drops a Codex sample from another turn", async () => {
  const { run, controller } = fixture();
  const publish = vi.fn();
  await run([...startup, done, { id: 6, result: { sourceTurnId: "older", text: "Stale" } }], {
    suggestion: { signal: controller.signal, publish },
  });
  expect(publish).not.toHaveBeenCalled();
});

it("ignores unsupported sampling and skips it entirely by default", async () => {
  const off = fixture();
  await off.run([...startup, done]);
  expect(off.sent.at(-1)).toMatchObject({ method: "turn/start" });
  const { run, controller } = fixture();
  const publish = vi.fn();
  await run([...startup, done, { id: 6, error: { code: -32601 } }], {
    suggestion: { signal: controller.signal, publish },
  });
  expect(publish).not.toHaveBeenCalled();
});

it("sends a message into the running turn and reports whether Codex took it", async () => {
  const { sent, run } = fixture();
  const read = vi.fn();
  const outcomes: Promise<string>[] = [];
  const senders: unknown[] = [];
  await run(
    [
      ...startup,
      { id: 100, result: { turnId } },
      { id: 101, error: { code: -32600, message: token } },
      done,
    ],
    {
      onSteerable: (steer) => {
        senders.push(steer);
        if (senders.length > 1) return;
        for (const text of ["Also " + token, "Again"])
          outcomes.push(
            steer!(text, read).then(
              () => "taken",
              (error: Error) => error.message,
            ),
          );
      },
    },
  );
  expect(await Promise.all(outcomes)).toEqual(["taken", "Codex could not take this message."]);
  expect(read).toHaveBeenCalledOnce();
  expect(senders.at(-1)).toBeUndefined();
  expect(sent).toContainEqual({
    id: 100,
    method: "turn/steer",
    params: {
      threadId,
      expectedTurnId: turnId,
      input: [{ type: "text", text: "Also [redacted]", text_elements: [] }],
    },
  });
});

it("reads the answer to a steer while a permission waits for the user", async () => {
  const { sent, ask, stream } = fixture();
  const asked = Promise.withResolvers<void>();
  const decision = Promise.withResolvers<boolean>();
  ask.mockImplementationOnce(() => {
    asked.resolve();
    return decision.promise;
  });
  const read = vi.fn();
  let steer: Steer | undefined;
  const approval = {
    id: 21,
    ...notify("item/commandExecution/requestApproval", { command: "run" }),
  };
  await stream(
    (async function* () {
      for (const frame of [...startup, approval]) yield JSON.stringify(frame);
      await asked.promise;
      const taken = steer!("Do this instead", read);
      yield JSON.stringify({ id: 100, result: { turnId } });
      await taken;
      expect(sent).not.toContainEqual(expect.objectContaining({ id: 21 }));
      decision.resolve(true);
      yield JSON.stringify(done);
    })(),
    {
      onSteerable: (sender) => {
        steer ??= sender;
      },
    },
  );
  expect(read).toHaveBeenCalledOnce();
  expect(sent).toContainEqual({ id: 21, result: { decision: "accept" } });
});

it("refuses the messages Codex has not answered when the turn is stopped", async () => {
  const { stream, controller } = fixture();
  let outcome: Promise<string> | undefined;
  const stopped = stream(
    (async function* () {
      for (const frame of startup) yield JSON.stringify(frame);
      controller.abort();
      yield JSON.stringify(done);
    })(),
    {
      onSteerable: (steer) => {
        outcome ??= steer?.("Late", () => {}).then(
          () => "taken",
          (error: Error) => error.message,
        );
      },
    },
  );
  await expect(stopped).rejects.toThrow();
  expect(await outcome).toBe("This turn has ended.");
});

it("sends the images of a steered message after its text", async () => {
  const { sent, run } = fixture();
  await run([...startup, { id: 100, result: { turnId } }, done], {
    onSteerable: (steer) =>
      void steer?.("Look", () => {}, [{ mimeType: "image/png", data: "AAAA" }]),
  });
  expect(sent).toContainEqual({
    id: 100,
    method: "turn/steer",
    params: {
      threadId,
      expectedTurnId: turnId,
      input: [
        { type: "text", text: "Look", text_elements: [] },
        { type: "image", url: "data:image/png;base64,AAAA" },
      ],
    },
  });
});
