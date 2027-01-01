import { randomUUID } from "node:crypto";

import {
  type Conversation,
  type Message,
  type Permission,
  type QueuedMessage,
  type Thread,
  type ThreadState,
  type ThreadId,
  type TurnFile,
  type TurnImage,
  type TurnOptions,
  type TurnStartup,
  ThreadError,
} from "@rofoundry/contracts";
import { logFailure } from "@rofoundry/contracts/diagnostics";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import type { AgentEvent, AgentInput } from "../agents/Agent.ts";
import { outcome, unreadNotice } from "./Delegation.ts";

export type Activity = ThreadState & { readonly thread: Thread };

const activityDetailLength = 200;
/** What a thread list shows of a tool: its name and the start of the first line of its input. */
function toolState(name: string, input = ""): NonNullable<ThreadState["tool"]> {
  const line = input.trimStart().split("\n", 1)[0]!.trimEnd();
  return { name, ...(line && { detail: line.slice(0, activityDetailLength) }) };
}

export type Prompt = {
  readonly prompt: string;
  readonly restart?: boolean;
  readonly senderThreadId?: ThreadId;
  readonly images?: ReadonlyArray<TurnImage>;
  readonly files?: ReadonlyArray<TurnFile>;
};

export function promptMessage(
  id: string,
  { prompt, senderThreadId, restart, images, files }: Prompt,
): Message {
  if (restart) return { id, kind: "notice", text: "Continuing the interrupted turn." };
  return {
    id,
    kind: "user",
    text: prompt,
    ...(senderThreadId && { senderThreadId }),
    ...(images?.length && { images }),
    ...(files?.length && { files }),
  };
}

/**
 * Sends a user message into a thread's running turn, with the images stored for it and the files
 * and folders it points to. It rejects
 * when the agent cannot take the message, and `read` runs once the agent has taken it.
 */
export type ThreadSteer = (
  text: string,
  read: () => void,
  images?: ReadonlyArray<TurnImage>,
  files?: ReadonlyArray<TurnFile>,
) => Promise<void>;

export type Run = (
  input: TurnOptions &
    Prompt & {
      readonly suggestion?: NonNullable<AgentInput["suggestion"]>;
      readonly thread: Thread;
      readonly sessionId: string | undefined;
      readonly onSession?: (id: string) => void;
      readonly onSettled?: () => void;
      /** Names the step before the agent works, and nothing once it does. */
      readonly onStartup?: (step: TurnStartup | undefined) => void;
      readonly onSteerable?: (steer: ThreadSteer | undefined) => void;
      readonly onTool: (event: Extract<AgentEvent, { type: "tool" | "toolCompleted" }>) => void;
      readonly emit: (message: Omit<Message, "id">) => void;
      readonly ask: (permission: Omit<Permission, "id">, signal?: AbortSignal) => Promise<boolean>;
    },
) => Effect.Effect<string | undefined, Error>;

export const problem = (reason: string) => new ThreadError({ reason });

function promptPrediction(
  turnId: string,
  show: (hint: NonNullable<Conversation["suggestion"]>) => void,
) {
  const controller = new AbortController();
  let hint: Conversation["suggestion"];
  return {
    signal: controller.signal,
    abort: () => controller.abort(),
    value: () => (controller.signal.aborted ? undefined : hint),
    publish(value: string) {
      const text = value.trim();
      if (controller.signal.aborted || hint || !text || text.startsWith("Delegated task")) return;
      hint = { turnId, text };
      show(hint);
    },
  };
}

const assistantBatchMs = 50;
/** How long a send waits for the agent to accept a message into its turn. */
export const steerWait = "2 seconds";
export type Steered = {
  readonly taken: boolean;
  readonly later?: Deferred.Deferred<boolean>;
};

export function conversation(
  history: ReadonlyArray<Message>,
  previousSession?: string,
  before: string | null = null,
  earlierUsage?: Conversation["earlierUsage"],
  onActivity?: (activity: Activity | undefined) => void,
) {
  let sessionId = previousSession;
  const transcript = [...history];
  type State = Omit<Conversation, "messages">;
  type Snapshot = { state: State; end: number; last: Message | undefined };
  let state: State = {
    activeToolIds: [],
    running: false,
    permission: null,
    queued: [],
    queueHeld: true,
    before,
    ...(earlierUsage ? { earlierUsage } : {}),
  };
  let active: Deferred.Deferred<void> | undefined;
  let decide: ((allow: boolean) => void) | undefined;
  // Only the last assistant message can change. Pin its value for queued readers and
  // copy each watcher's new messages when it pulls, even if it skips several updates.
  const snapshot = (): Snapshot => ({ state, end: transcript.length, last: transcript.at(-1) });
  const listeners = new Set<(value: Snapshot) => void>();
  const update = (patch?: Partial<State>) => {
    if (patch) state = { ...state, ...patch };
    if (!listeners.size) return;
    const current = snapshot();
    for (const publish of listeners) publish(current);
  };
  const publishMessage = (message: Omit<Message, "id">) => {
    const last = transcript.at(-1);
    if (last?.kind === "assistant" && message.kind === "assistant") {
      transcript[transcript.length - 1] = { ...last, text: last.text + message.text };
    } else {
      transcript.push({ ...message, id: randomUUID() });
    }
    update();
  };

  let pendingText = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    const text = pendingText;
    pendingText = "";
    publishMessage({ kind: "assistant", text });
  };
  const emit = (message: Omit<Message, "id">) => {
    if (message.kind !== "assistant") {
      flush();
      publishMessage(message);
    } else if (message.text) {
      pendingText += message.text;
      timer ??= setTimeout(flush, assistantBatchMs);
    }
  };

  const firstWatcher = Deferred.makeUnsafe<void>();
  const watch = Stream.callback<Snapshot>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const publish = (value: Snapshot) => Queue.offerUnsafe(queue, value);
          listeners.add(publish);
          Deferred.doneUnsafe(firstWatcher, Effect.void);
          publish(snapshot());
          return publish;
        }),
        (publish) => Effect.sync(() => listeners.delete(publish)),
      ),
    { bufferSize: 1, strategy: "sliding" },
  ).pipe(
    Stream.mapAccum(
      () => ({ count: 0, textLength: 0 }),
      ({ count, textLength }, { state: current, end, last }) => {
        const previous = count === end ? last : count ? transcript[count - 1] : undefined;
        const append = previous?.text.slice(textLength) ?? "";
        const messages = transcript.slice(count, end);
        if (messages.length) messages[messages.length - 1] = last!;
        const next = { count: end, textLength: last?.text.length ?? 0 };
        return [next, [{ ...current, append, messages }]];
      },
    ),
  );

  const respond = (id: string, allow: boolean) =>
    Effect.suspend(() => {
      if (!decide || state.permission?.id !== id)
        return Effect.fail(problem("This permission request has expired."));
      decide(allow);
      return Effect.void;
    });

  let prediction: ReturnType<typeof promptPrediction> | undefined;
  let generation = 0;
  const interrupt = Effect.sync(() => {
    generation++;
    prediction?.abort();
    if (state.suggestion) update({ suggestion: undefined });
    flush();
    if (active) Deferred.doneUnsafe(active, Effect.void);
    decide?.(false);
  });

  /** Marks the running turn as one to continue later, if its agent has started. */
  let markInterrupted: (() => void) | undefined;
  /** Stops the running turn like `interrupt`, and lets `save` know that it can continue later. */
  const suspend = Effect.sync(() => {
    generation++;
    prediction?.abort();
    flush();
    markInterrupted?.();
    // A pending approval ends with the turn. An answer now would reach the agent as a refusal.
    if (active) Deferred.doneUnsafe(active, Effect.void);
  });

  const admission = Semaphore.makeUnsafe(1);
  let tail: Deferred.Deferred<void> | undefined;
  // The running turn's sender, with the messages its agent has accepted and not read yet.
  let steering:
    | { readonly send: ThreadSteer; readonly unread: Set<object>; readonly live: () => boolean }
    | undefined;
  /**
   * Sends a message into the running turn. `taken` says whether the agent accepted it. An agent
   * that has not answered in time leaves `later`, which ends with its answer: the message may
   * still join the turn, and it is shown in the conversation when it does.
   */
  const steer = (
    prompt: string,
    text: string,
    images?: ReadonlyArray<TurnImage>,
    files?: ReadonlyArray<TurnFile>,
  ) =>
    Effect.suspend(() => {
      const target = steering;
      if (!target?.live()) return Effect.succeed<Steered>({ taken: false });
      const entry = { read: false };
      const read = () => {
        entry.read = true;
        target.unread.delete(entry);
      };
      const answer = Deferred.makeUnsafe<boolean>();
      const settle = (taken: boolean) => {
        if (taken) {
          flush();
          publishMessage({
            kind: "user",
            text: prompt,
            ...(images?.length && { images }),
            ...(files?.length && { files }),
          });
          if (!entry.read) target.unread.add(entry);
        }
        Deferred.doneUnsafe(answer, Effect.succeed(taken));
      };
      target.send(text, read, images, files).then(
        () => settle(steering === target),
        () => settle(false),
      );
      return Deferred.await(answer).pipe(
        Effect.timeoutOption(steerWait),
        Effect.map(
          Option.match({
            onNone: (): Steered => ({ taken: false, later: answer }),
            onSome: (taken): Steered => ({ taken }),
          }),
        ),
      );
    });
  const runTurn = (
    thread: Thread,
    input: Prompt & { suggestNextPrompt?: true },
    run: Run,
    save: (
      messages: ReadonlyArray<Message>,
      sessionId: string | undefined,
      resumable: boolean,
    ) => Effect.Effect<void, ThreadError>,
    record: Effect.Effect<string, ThreadError>,
    queued?: () => void,
  ) =>
    Effect.gen(function* () {
      const submitted = generation;
      const done = Deferred.makeUnsafe<void>();
      const { promptId, previous } = yield* admission.withPermits(1)(
        Effect.gen(function* () {
          if (tail && !queued)
            return yield* problem("Wait for this turn to finish or stop it first.");
          const entry = { previous: tail, promptId: yield* record };
          tail = done;
          return entry;
        }),
      );
      if (previous) {
        queued?.();
        yield* Deferred.await(previous);
      }
      const controller = Deferred.makeUnsafe<void>();
      active = controller;
      if (previous && submitted !== generation) Deferred.doneUnsafe(controller, Effect.void);
      const receiving = () => active === controller && !Deferred.isDoneUnsafe(controller);
      const calls = new Map<string, string>();
      const unread = new Set<object>();
      let sender: typeof steering;
      const offset = transcript.length + 1;
      const updateTurn = (patch: Partial<State>, idle?: "done" | "failed") => {
        update(patch);
        if (state.permission) {
          const { tool, description } = state.permission;
          onActivity?.({ thread, status: "waiting", tool: toolState(tool, description) });
        } else if (state.running) {
          let tool: ThreadState["tool"];
          for (let i = transcript.length - 1; i >= offset; i--) {
            const message = transcript[i]!;
            if (message.kind === "tool") {
              tool = toolState(message.text, message.detail);
              break;
            }
          }
          onActivity?.({ thread, status: "working", ...(tool && { tool }) });
        } else {
          const changed = transcript.slice(offset).filter(({ kind }) => kind === "file");
          const files = new Set(changed.map(({ text }) => text)).size;
          onActivity?.(idle && { thread, status: idle, ...(files && { files }) });
        }
      };
      prediction?.abort();
      const { suggestNextPrompt, ...prompt } = input;
      const pending =
        suggestNextPrompt && !thread.parentThreadId && !input.senderThreadId && !input.restart
          ? promptPrediction(promptId, (suggestion) => {
              if (!state.running) update({ suggestion });
            })
          : undefined;
      prediction = pending;
      transcript.push(promptMessage(promptId, input));
      updateTurn({
        suggestion: undefined,
        running: true,
        turn: { id: promptId, startedAt: Date.now() },
        startup: "agent",
      });
      let phase: "starting" | "running" | "settled" | "interrupted" = "starting";
      markInterrupted = () => {
        if (phase === "running" && receiving()) phase = "interrupted";
      };
      const ask = (request: Omit<Permission, "id">, signal?: AbortSignal) =>
        new Promise<boolean>((resolve) => {
          if (signal?.aborted || !receiving() || decide) {
            resolve(false);
            return;
          }
          const cancel = () => decide?.(false);
          signal?.addEventListener("abort", cancel, { once: true });
          decide = (answer) => {
            signal?.removeEventListener("abort", cancel);
            decide = undefined;
            updateTurn({ permission: null });
            resolve(answer);
          };
          flush();
          updateTurn({ permission: { ...request, id: randomUUID() } });
        });
      const execute = Effect.suspend(() =>
        receiving()
          ? run({
              thread,
              ...prompt,
              ...(pending && { suggestion: pending }),
              sessionId,
              onSession: (id) => {
                if (receiving() && id.trim()) {
                  sessionId = id;
                  if (phase === "starting") phase = "running";
                }
              },
              onSettled: () => {
                phase = "settled";
              },
              onStartup: (startup) => {
                if (receiving() && state.startup !== startup) update({ startup });
              },
              onSteerable: (send) => {
                if (steering === sender) steering = undefined;
                sender = send && receiving() ? { send, unread, live: receiving } : undefined;
                if (sender) steering = sender;
              },
              onTool: (event) => {
                if (!receiving()) return;
                flush();
                if (event.type === "toolCompleted") {
                  if (calls.delete(event.id)) update({ activeToolIds: [...calls.values()] });
                  return;
                }
                const id = randomUUID();
                calls.set(event.id, id);
                const message: Message = {
                  id,
                  kind: "tool",
                  text: event.tool,
                  ...(event.detail && { detail: event.detail }),
                };
                transcript.push(message);
                updateTurn({ activeToolIds: [...calls.values()] });
              },
              emit: (message) => {
                if (receiving()) emit(message);
              },
              ask,
            })
          : Effect.undefined,
      );
      return yield* execute.pipe(
        Effect.tapCause(logFailure("agent.failed")),
        Effect.withSpan(`Agent.turn.${thread.provider}`, { attributes: { threadId: thread.id } }),
        Effect.tap((id) =>
          Effect.sync(() => {
            if (id) sessionId = id;
            phase = "settled";
          }),
        ),
        Effect.catch((error) =>
          Effect.sync(() => {
            phase = "settled";
            if (!Deferred.isDoneUnsafe(controller)) emit({ kind: "error", text: error.message });
          }),
        ),
        Effect.raceFirst(Deferred.await(controller)),
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            if (phase === "running" && receiving() && !decide) phase = "interrupted";
            Deferred.doneUnsafe(controller, Effect.void);
          }),
        ),
        Effect.ensuring(
          Effect.gen(function* () {
            flush();
            decide?.(false);
            if (steering === sender) steering = undefined;
            if (unread.size) emit({ kind: "notice", text: unreadNotice });
            if (!Deferred.doneUnsafe(controller, Effect.void)) {
              emit({ kind: "notice", text: "Turn stopped." });
            }
            if (calls.size) update({ activeToolIds: [] });
            const messages = transcript.slice(offset);
            const idle = yield* save(
              messages,
              sessionId,
              phase === "interrupted" && !messages.some((m) => m.kind === "error"),
            ).pipe(
              Effect.match({
                onFailure: (error) => {
                  emit({ kind: "error", text: error.reason });
                  return "failed" as const;
                },
                onSuccess: (): "done" | "failed" | undefined => {
                  if (phase !== "settled") return undefined;
                  const { status } = outcome(messages);
                  return status === "completed" ? "done" : status === "failed" ? status : undefined;
                },
              }),
            );
            active = undefined;
            if (idle !== "done" || tail !== done) pending?.abort();
            if (tail === done) {
              tail = undefined;
              updateTurn(
                {
                  running: false,
                  startup: undefined,
                  suggestion: pending?.value(),
                },
                idle,
              );
            }
            Deferred.doneUnsafe(done, Effect.void);
          }),
        ),
      );
    });
  const awaitFirstWatcher = Deferred.await(firstWatcher).pipe(Effect.timeoutOption("10 seconds"));
  return {
    watch,
    runTurn,
    interrupt,
    suspend,
    respond,
    awaitFirstWatcher,
    steer,
    busy: () => tail !== undefined,
    setQueue: (queued: ReadonlyArray<QueuedMessage>, queueHeld: boolean) =>
      update({ queued, queueHeld }),
  };
}
