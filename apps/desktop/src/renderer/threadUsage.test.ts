import type { Conversation, Message } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it } from "vitest";
import { threadUsage, tokenSpeed, usageLabel, withThreadUsage } from "./threadUsage.ts";

it("separates cached and fresh input and counts only reported costs", () => {
  const usage = { input: 12, cached: 20, written: 5, output: 4 };
  const summary = threadUsage([
    { id: "1", kind: "assistant", text: "$200" },
    { id: "3", kind: "usage", text: "Turn usage", usage: { ...usage, usd: 0.125, ms: 500 } },
    { id: "4", kind: "usage", text: "Turn usage", usage },
  ]);
  expect(summary).toEqual({
    input: 24,
    cached: 40,
    written: 10,
    output: 8,
    ms: 500,
    timedOutput: 4,
    tokenTurns: 2,
    costTurns: 1,
    usd: 0.125,
  });
  expect(usageLabel(summary!)).toBe("82 tokens · 8 tk/s");
  expect(usageLabel(usage)).toBe("41 tokens");
  expect(usageLabel({ ...usage, output: 2000, ms: 40_000 })).toBe("2,037 tokens · 50 tk/s");
  expect(tokenSpeed({ ...usage, ms: 0 })).toBeUndefined();
});

it("distinguishes a reported zero from missing data", () => {
  expect(threadUsage([])).toBeUndefined();
  expect(threadUsage([{ id: "1", kind: "error", text: "No response" }])).toBeUndefined();
  const usage = { input: 1, cached: 0, written: 0, output: 0 };
  const turn = { id: "1", kind: "usage", text: "Turn usage" } as const;
  expect(threadUsage([{ ...turn, usage: { ...usage, usd: 0 } }])?.usd).toBe(0);
  expect(threadUsage([{ ...turn, usage }])).not.toHaveProperty("usd");
});

it("counts history and new turns once per subscription while text streams", async () => {
  const tokens = { input: 5, cached: 3, written: 2, output: 1 };
  const initial: Conversation = {
    activeToolIds: [],
    before: "1",
    earlierUsage: { ...tokens, ms: 0, timedOutput: 0, tokenTurns: 1, costTurns: 0 },
    messages: [{ id: "1", kind: "usage", text: "Turn usage", usage: { ...tokens, usd: 0.25 } }],
    running: true,
    permission: null,
    queued: [],
    queueHeld: true,
  };
  const reply: Message = { id: "2", kind: "assistant", text: "Hi" };
  const messages = [...initial.messages, { ...reply, text: "Hi there" }];
  const finished: Conversation = {
    ...initial,
    running: false,
    messages: [
      ...messages,
      { id: "3", kind: "usage", text: "Turn usage", usage: tokens },
      { id: "4", kind: "usage", text: "Turn usage", usage: { ...tokens, usd: 0.125 } },
    ],
  };
  const stream = Stream.make(
    initial,
    { ...initial, messages: [...initial.messages, reply] },
    { ...initial, messages },
    finished,
  ).pipe(withThreadUsage, Stream.runCollect);
  const updates = await Effect.runPromise(stream);
  const summary = updates[0]?.usage;
  expect(summary).toEqual({
    input: 10,
    cached: 6,
    written: 4,
    output: 2,
    ms: 0,
    timedOutput: 0,
    tokenTurns: 2,
    costTurns: 1,
    usd: 0.25,
  });
  expect(updates[1]?.usage).toBe(summary);
  expect(updates[2]).toEqual({ ...initial, messages, usage: summary });
  expect(updates[2]?.usage).toBe(summary);
  expect(updates[3]?.usage).toEqual({
    input: 20,
    cached: 12,
    written: 8,
    output: 4,
    ms: 0,
    timedOutput: 0,
    tokenTurns: 4,
    costTurns: 2,
    usd: 0.375,
  });
  expect(await Effect.runPromise(stream)).toEqual(updates);
});
