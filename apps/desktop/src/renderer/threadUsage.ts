import { messagesAtom, registry } from "./i18n/runtime.ts";
import type { Conversation, Message, TurnUsage, UsageSummary } from "@rofoundry/contracts";
import * as Stream from "effect/Stream";

type UsageState = { count: number; usage: UsageSummary | undefined };

export const withThreadUsage = Stream.mapAccum(
  (): UsageState | undefined => undefined,
  (previous, conversation: Conversation) => {
    const { messages, earlierUsage } = conversation;
    const count = messages.length;
    if (previous?.count === count) {
      return [previous, [{ ...conversation, usage: previous.usage }]];
    }
    const usage = previous
      ? threadUsage(messages.slice(previous.count), previous.usage)
      : threadUsage(messages, earlierUsage);
    return [{ count, usage }, [{ ...conversation, usage }]];
  },
);

export function threadUsage(messages: readonly Message[], earlier?: UsageSummary) {
  let {
    input = 0,
    cached = 0,
    written = 0,
    output = 0,
    ms = 0,
    timedOutput = 0,
    tokenTurns = 0,
    costTurns = 0,
    usd = 0,
  } = earlier ?? {};
  for (const message of messages) {
    if (message.kind === "usage" && message.usage) {
      const usage = message.usage;
      input += usage.input;
      cached += usage.cached;
      written += usage.written;
      output += usage.output;
      if (usage.ms !== undefined) {
        ms += usage.ms;
        timedOutput += usage.output;
      }
      tokenTurns++;
      if (usage.usd !== undefined) {
        costTurns++;
        usd += usage.usd;
      }
    } else if (message.kind === "cost" && /^\$\d+(?:\.\d+)?$/.test(message.text)) {
      costTurns++;
      usd += Number(message.text.slice(1));
    }
  }
  if (!tokenTurns && !costTurns) return undefined;
  if (
    tokenTurns === earlier?.tokenTurns &&
    ms === earlier.ms &&
    costTurns === earlier.costTurns &&
    earlier.usd === (costTurns ? usd : undefined)
  )
    return earlier;
  return {
    input,
    cached,
    written,
    output,
    ms,
    timedOutput,
    tokenTurns,
    costTurns,
    ...(costTurns ? { usd } : {}),
  };
}

/** Output tokens per second of model time, or undefined when the provider gave no time. */
export function tokenSpeed(usage: TurnUsage | UsageSummary, messages = registry.get(messagesAtom)) {
  const output = "timedOutput" in usage ? usage.timedOutput : usage.output;
  if (!usage.ms) return undefined;
  const speed = (output * 1000) / usage.ms;
  return messages.threads.speed(
    speed.toLocaleString(messages.tag, { maximumFractionDigits: speed < 10 ? 1 : 0 }),
  );
}

export function usageLabel(usage: TurnUsage | UsageSummary, messages = registry.get(messagesAtom)) {
  const count = usage.input + usage.cached + usage.written + usage.output;
  return [messages.threads.tokens(count), tokenSpeed(usage, messages)].filter(Boolean).join(" · ");
}
