import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { randomUUID } from "node:crypto";

import {
  type FollowUp,
  UsageSummary,
  Message,
  Project,
  projectModel,
  type ProjectId,
  type Provider,
  type StartThreadInput,
  type TextModel,
  Thread,
  type ThreadActivity,
  type ThreadAlert,
  ThreadError,
  ThreadId,
  TurnFile,
  TurnImage,
  TurnInput,
  TurnOptions,
} from "@rofoundry/contracts";
import { log } from "@rofoundry/contracts/diagnostics";
import { and, desc, eq, getTableColumns, isNotNull, or, type SQL, sql } from "drizzle-orm";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as RcMap from "effect/RcMap";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as Struct from "effect/Struct";

import { Database } from "../persistence/Database.ts";
import { leftovers } from "../resources/Workload.ts";
import { projects, queuedMessages, threads, turns } from "../persistence/schema.ts";
import {
  conversation,
  problem,
  promptMessage,
  type Activity,
  type Run,
  type Steered,
} from "./Conversation.ts";
import { completionPrompt, delegations, outcome, withMentions, type Task } from "./Delegation.ts";
import { searchMessages } from "./messageSearch.ts";
import * as TurnFiles from "./TurnFiles.ts";
import type { TurnImages } from "./TurnImages.ts";

type Restart = {
  id: string;
  sessionId: string;
  kind: NonNullable<typeof turns.$inferSelect.restart>;
  ready: Effect.Effect<void>;
  /** The user resumed the project, so the setting for server restarts does not apply. */
  requested: boolean;
};
const restartPrompt =
  "Continue the interrupted task where you left off. Before repeating any action that changes state, check whether it already took effect or is still running. If you cannot tell, report the uncertainty instead of repeating it. Do not assume previous approvals still apply.";
const maxRestarts = 3;
const restartWindowMs = 5 * 60 * 1000;
const allWork = 1000;

type PreparedThread = { projectId: ProjectId; provider?: Provider; title: string };
type FirstTurn = { projectId: ProjectId } & StartThreadInput;
type Launch = { senderThreadId: ThreadId; parentThreadId: ThreadId | null };
type Workspace = Pick<Thread, "folder" | "branch" | "baseCommit">;
export interface Services {
  readonly create: (
    project: Project,
    id: ThreadId,
    title: string,
  ) => Effect.Effect<Workspace, Error>;
  /** Installs the tools of a new worktree. It can run again after it failed or was stopped. */
  readonly prepare: (thread: Thread) => Effect.Effect<unknown, Error>;
  readonly rename: (
    project: Project,
    thread: Thread,
    title: string,
    save: (branch: string) => Effect.Effect<void, Error>,
  ) => Effect.Effect<void, Error>;
  readonly verify: (project: Project, thread: Thread) => Effect.Effect<unknown, Error>;
  readonly discard: (
    project: Project,
    id: ThreadId,
    tree: Workspace,
  ) => Effect.Effect<unknown, Error>;
  readonly run: Run;
  readonly images: Pick<TurnImages, "save" | "url">;
  readonly generateTitle: (
    provider: Provider,
    projectName: string,
    prompt: string,
    model?: string,
    effort?: TurnOptions["effort"],
    /** The stored images of a first message without text. */
    attached?: { readonly threadId: ThreadId; readonly images: ReadonlyArray<TurnImage> },
  ) => Effect.Effect<string, Error>;
}

const decodeThreads = Schema.decodeUnknownEffect(Schema.Array(Thread));
const decodeProject = Schema.decodeUnknownEffect(Project);
const decodeWorkspace = Schema.decodeUnknownEffect(
  Schema.Struct({ thread: Thread, project: Project }),
);
const decodeTurn = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Message)));
const decodeImages = Schema.decodeUnknownEffect(Schema.Array(TurnImage));
const decodeFiles = Schema.decodeUnknownEffect(Schema.Array(TurnFile));
const decodeInput = Schema.decodeUnknownEffect(TurnInput);
type Content = Pick<TurnInput, "prompt" | "images" | "files">;
/** A message needs text, an image or a file. */
const isBlank = ({ prompt, images, files }: Content) =>
  !prompt.trim() && !images?.length && !files?.length;
/** What names a thread until its title is generated: its first message's text, else an attachment. */
const firstTitle = ({ prompt, images, files }: Content) =>
  shortTitle(prompt) ||
  shortTitle(images?.[0]?.name ?? "") ||
  (files?.[0] ? shortTitle(TurnFiles.fileName(files[0].path)) : "") ||
  "New thread";
const sentError = () => problem("This message was already sent.");
/** A message joins a running turn only when it asks for the turn's own options. */
const sameOptions = (turn: TurnOptions | undefined, message: TurnOptions) =>
  !!turn &&
  turn.mode === message.mode &&
  turn.model === message.model &&
  turn.effort === message.effort &&
  !turn.fast === !message.fast;
const visibleQueue = (rows: ReadonlyArray<typeof queuedMessages.$inferSelect>) =>
  rows.map(({ id, prompt, images, files }) => ({
    id,
    prompt,
    ...(images?.length && { images }),
    ...(files?.length && { files }),
  }));
/** A message's images and files once the thread holds them. */
type Stored = {
  readonly images: ReadonlyArray<TurnImage> | undefined;
  readonly files: ReadonlyArray<TurnFile> | undefined;
};
const storedOf = (row: {
  readonly images: ReadonlyArray<TurnImage> | null;
  readonly files: ReadonlyArray<TurnFile> | null;
}): Stored | undefined =>
  row.images?.length || row.files?.length
    ? { images: row.images?.length ? row.images : undefined, files: row.files ?? undefined }
    : undefined;
const pageTurns = 20;
const stoppedEarly = "The server stopped before this turn finished.";
const transcriptKinds = new Set<Message["kind"]>(["user", "assistant", "file", "error", "notice"]);
const storageError = () => problem("Could not read or save this conversation.");
const workspaceError = (error: Error) => problem(error.message);

function shortTitle(text: string) {
  const limit = 72;
  const title = text
    .trim()
    .split(/\s+/u, limit + 1)
    .join(" ");
  if (title.length <= limit) return title;
  const chars = Array.from(title.slice(0, (limit + 1) * 2));
  if (chars.length <= limit) return title;
  const prefix = chars.slice(0, limit - 1).join("");
  const boundary = prefix.lastIndexOf(" ");
  return (
    (chars[limit - 1] !== " " && boundary >= limit / 2
      ? prefix.slice(0, boundary)
      : prefix.trimEnd()) + "…"
  );
}

const pausedError = () => problem("This thread is paused. Resume it first.");
const projectPausedError = () => problem("This project is paused. Resume it first.");
/** A thread as the hub shows it. A paused project pauses all its threads. */
const threadFields = {
  ...getTableColumns(threads),
  paused: or(threads.paused, projects.paused)!.mapWith(Boolean).as("effectivePaused"),
};

export const launchGuard = Effect.gen(function* () {
  const database = yield* Database;
  return Effect.fn("Threads.canLaunch")(function* (id: string) {
    const [row] = yield* database
      .select({ paused: threadFields.paused })
      .from(threads)
      .innerJoin(projects, eq(threads.projectId, projects.id))
      .where(eq(threads.id, id))
      .pipe(Effect.mapError(storageError));
    if (!row) return yield* problem("This thread no longer exists.");
    if (row.paused) return yield* pausedError();
    return yield* Effect.void;
  });
});

export const make = Effect.fn("Threads.make")(function* (
  services: Services,
  allows?: (provider: Provider, model?: string) => boolean,
  pendingReviews: Effect.Effect<ReadonlySet<string>> = Effect.succeed(new Set<string>()),
  release: (id: ThreadId) => Effect.Effect<void, ThreadError> = () => Effect.void,
) {
  const database = yield* Database;
  const sqlite = yield* SqliteClient.SqliteClient;
  const earlierUsage = Effect.fn("Threads.earlierUsage")(function* (id: ThreadId, before: string) {
    const [row] = yield* sqlite`
      WITH usage AS (
        SELECT m.value ->> '$.usage.input' AS input, m.value ->> '$.usage.cached' AS cached,
          m.value ->> '$.usage.written' AS written, m.value ->> '$.usage.output' AS output,
          m.value ->> '$.usage.ms' AS ms,
          m.value ->> '$.usage.usd' AS usd
        FROM turns t, jsonb_each(t.result) m
        WHERE t.threadId = ${id} AND (t.createdAt,t.rowid) < (
          SELECT createdAt,rowid FROM turns WHERE id = ${before} AND threadId = ${id}
        ) AND m.value ->> '$.kind' = 'usage'
      )
      SELECT total(input) AS input,total(cached) AS cached,total(written) AS written,total(output) AS output,
        total(usd) AS usd,total(ms) AS ms,total(CASE WHEN ms IS NOT NULL THEN output END) AS timedOutput,
        count(input) AS tokenTurns,count(usd) AS costTurns FROM usage
    `;
    return yield* Schema.decodeUnknownEffect(UsageSummary)(row);
  }, Effect.mapError(storageError));
  const lifetime = yield* Effect.scope;
  const changes = yield* PubSub.unbounded<ProjectId>();
  const activity = new Map<ThreadId, Activity>();
  const activeStatus = (id: ThreadId) => {
    const status = activity.get(id)?.status;
    return status === "done" || status === "failed" ? undefined : status;
  };
  const alerts = yield* PubSub.unbounded<ThreadAlert>();
  const watchThreadAlerts = Stream.unwrap(
    PubSub.subscribe(alerts).pipe(
      Effect.map((subscription) => Stream.fromSubscription(subscription)),
    ),
  );
  const updates = yield* PubSub.sliding<void>(1);
  const watchThreadActivity = Stream.unwrap(
    Effect.gen(function* () {
      const subscription = yield* PubSub.subscribe(updates);
      return Stream.fromSubscription(subscription).pipe(
        Stream.prepend([undefined]),
        Stream.map((): ThreadActivity => {
          const active: Record<ThreadId, ThreadActivity["threads"][ThreadId]> = {};
          const counts = new Map<ProjectId, Record<Activity["status"], number>>();
          for (const [
            id,
            {
              thread: { projectId },
              ...state
            },
          ] of activity) {
            const { status } = state;
            active[id] = state;
            const totals = counts.get(projectId) ?? { working: 0, done: 0, waiting: 0, failed: 0 };
            totals[status]++;
            counts.set(projectId, totals);
          }
          return { threads: active, projects: Object.fromEntries(counts) };
        }),
      );
    }),
  );

  const getProject = Effect.fn("Threads.project")(function* (id: ProjectId) {
    const [project] = yield* database
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .pipe(Effect.mapError(storageError));
    if (!project) return yield* problem("This project no longer exists.");
    return yield* decodeProject(project).pipe(Effect.mapError(storageError));
  });

  const listThreads = ({ projectId }: { projectId: ProjectId }) =>
    database
      .select(threadFields)
      .from(threads)
      .innerJoin(projects, eq(threads.projectId, projects.id))
      .where(eq(threads.projectId, projectId))
      .orderBy(threads.createdAt)
      .pipe(Effect.flatMap(decodeThreads), Effect.mapError(storageError));

  const watchThreads = (input: { projectId: ProjectId }) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.fromSubscription(subscription).pipe(
          Stream.filter((id) => id === input.projectId),
          Stream.prepend([input.projectId]),
          Stream.mapEffect(() => listThreads(input)),
        );
      }),
    );

  const getThread = Effect.fn("Threads.get")(function* (id: ThreadId, projectId?: ProjectId) {
    const [thread] = yield* database
      .select(threadFields)
      .from(threads)
      .innerJoin(projects, eq(threads.projectId, projects.id))
      .where(
        and(
          eq(threads.id, id),
          projectId === undefined ? undefined : eq(threads.projectId, projectId),
        ),
      )
      .pipe(Effect.flatMap(decodeThreads), Effect.mapError(storageError));
    if (!thread) return yield* problem("This thread no longer exists.");
    return thread;
  });
  /** The thread that the lists show for this one. A subagent is in none, so its first parent is. */
  const listedThread = Effect.fnUntraced(function* (thread: Thread) {
    let listed = thread;
    while (listed.parentThreadId) listed = yield* getThread(listed.parentThreadId);
    return listed;
  });

  const history = Effect.fn("Threads.history")(function* (
    id: ThreadId,
    before?: string,
    all = false,
  ) {
    const earlier =
      before === undefined
        ? undefined
        : sql`(${turns.createdAt}, rowid) < (
      SELECT createdAt, rowid FROM turns WHERE id = ${before} AND threadId = ${id}
    )`;
    const rows = yield* database
      .select({
        id: turns.id,
        prompt: turns.prompt,
        images: turns.images,
        files: turns.files,
        restartOf: turns.restartOf,
        senderThreadId: turns.senderThreadId,
        result: turns.result,
      })
      .from(turns)
      .where(and(eq(turns.threadId, id), earlier))
      .orderBy(desc(turns.createdAt), desc(sql`rowid`))
      .limit(all ? -1 : pageTurns + 1);
    const more = !all && rows.length > pageTurns;
    if (more) rows.pop();
    rows.reverse();
    const messages: Message[] = [];
    for (const row of rows) {
      messages.push(
        promptMessage(row.id, {
          prompt: row.prompt,
          restart: !!row.restartOf,
          ...(row.images ? { images: yield* decodeImages(row.images) } : {}),
          ...(row.files ? { files: yield* decodeFiles(row.files) } : {}),
          ...(row.senderThreadId
            ? { senderThreadId: yield* Schema.decodeEffect(ThreadId)(row.senderThreadId) }
            : {}),
        }),
      );
      if (row.result === null)
        messages.push({
          id: row.id + "-notice",
          kind: "notice",
          text: stoppedEarly,
        });
      else messages.push(...(yield* decodeTurn(row.result)));
    }
    return { messages, before: more ? rows[0]!.id : null };
  }, Effect.mapError(storageError));
  const readHistory = ({
    threadId,
    before,
    all,
  }: {
    threadId: ThreadId;
    before: string;
    all: boolean;
  }) => history(threadId, before, all);
  // Threads whose queued messages go out on their own. A stop, a failed turn and a server restart
  // hold the queue until the user sends a message again.
  const flowing = new Set<ThreadId>();
  /** The options of each thread's running turn. */
  const turnOptions = new Map<ThreadId, TurnOptions>();
  /**
   * Queued messages the running turn was offered. `later` is the answer of an agent that had not
   * given it in time: the message may still join the turn.
   */
  const offers = new Map<
    string,
    { readonly prompt: string; readonly later?: Deferred.Deferred<boolean> }
  >();
  /** Whether a message with these options can join the thread's running turn. */
  const joins = (thread: Thread, options: TurnOptions) =>
    sameOptions(turnOptions.get(thread.id), {
      ...options,
      mode: options.mode ?? thread.initialOptions?.mode ?? "ask",
    });
  const queuedFor = (id: ThreadId) =>
    database
      .select()
      .from(queuedMessages)
      .where(eq(queuedMessages.threadId, id))
      .orderBy(queuedMessages.createdAt, sql`rowid`)
      .pipe(Effect.mapError(storageError));
  const loadChat = Effect.fn("Threads.loadChat")(function* (id: ThreadId) {
    const { messages, before } = yield* history(id);
    const queued = yield* queuedFor(id);
    const [last] = yield* database
      .select({ session: turns.sessionId })
      .from(turns)
      .where(and(eq(turns.threadId, id), isNotNull(turns.sessionId)))
      .orderBy(desc(turns.createdAt), desc(sql`rowid`))
      .limit(1)
      .pipe(Effect.mapError(storageError));
    const chat = conversation(
      messages,
      last?.session ?? undefined,
      before,
      before ? yield* earlierUsage(id, before) : undefined,
      (entry) => {
        // Its thread answers for a subagent that ended.
        const ended = entry?.status === "done" || entry?.status === "failed";
        if (entry && !(ended && entry.thread.parentThreadId)) {
          const previous = activity.get(id)?.status;
          activity.set(id, entry);
          const { thread, status } = entry;
          if (status !== "working" && status !== previous) {
            PubSub.publishUnsafe(alerts, {
              threadId: id,
              projectId: thread.projectId,
              title: thread.title,
              kind: status,
            });
          }
        } else activity.delete(id);
        PubSub.publishUnsafe(updates, undefined);
      },
    );
    chat.setQueue(visibleQueue(queued), !flowing.has(id));
    yield* Effect.addFinalizer(() => chat.interrupt);
    return chat;
  });
  const chats = yield* RcMap.make({ lookup: loadChat });
  const gates = yield* RcMap.make({ lookup: (_id: ThreadId) => Semaphore.make(1) });
  const exclusive = <A>(id: ThreadId, action: Effect.Effect<A, ThreadError>) =>
    RcMap.get(gates, id).pipe(
      Effect.flatMap((gate) => gate.withPermits(1)(action.pipe(Effect.uninterruptible))),
      Effect.scoped,
    );
  const tasks = delegations();
  const branchLocks = yield* RcMap.make({ lookup: (_id: ThreadId) => Semaphore.make(1) });
  const withBranch = <A, E>(id: ThreadId, action: Effect.Effect<A, E>) =>
    RcMap.get(branchLocks, id).pipe(
      Effect.flatMap((lock) => lock.withPermits(1)(action)),
      Effect.scoped,
    );

  const verifiedWorkspace = Effect.fn("Threads.verified")(
    function* (threadId: ThreadId, projectId?: ProjectId) {
      const [row] = yield* database
        .select({ thread: threadFields, project: projects })
        .from(threads)
        .innerJoin(projects, eq(threads.projectId, projects.id))
        .where(
          and(
            eq(threads.id, threadId),
            projectId === undefined ? undefined : eq(threads.projectId, projectId),
          ),
        )
        .pipe(Effect.mapError(storageError));
      if (!row) return yield* problem("This thread no longer exists.");
      const workspace = yield* decodeWorkspace(row).pipe(Effect.mapError(storageError));
      yield* services
        .verify(workspace.project, workspace.thread)
        .pipe(
          Effect.mapError(
            (error) => new ThreadError({ operation: "checkout", reason: error.message }),
          ),
        );
      return workspace;
    },
    (action, threadId, _projectId?: ProjectId) => withBranch(threadId, action),
  );
  const verified = (threadId: ThreadId, projectId?: ProjectId) =>
    verifiedWorkspace(threadId, projectId).pipe(Effect.map(({ thread }) => thread));
  const runs = yield* Scope.fork(lifetime, "parallel");
  /** Threads whose running turn stops for a project pause and continues after it. */
  const suspending = new Set<ThreadId>();
  let blockedAtShutdown: Set<string> | undefined;
  let continueAfterRestart = true;
  yield* Scope.addFinalizerExit(lifetime, (exit) =>
    Effect.gen(function* () {
      if (!Exit.isSuccess(exit)) return;
      blockedAtShutdown = new Set(yield* pendingReviews);
      for (const [id, { status }] of activity) {
        if (status === "waiting") blockedAtShutdown.add(id);
      }
    }),
  );
  const pending = isNotNull(turns.restart);
  const cancelRestart = (id: ThreadId) =>
    database
      .update(turns)
      .set({ restart: null })
      .where(and(eq(turns.threadId, id), pending))
      .pipe(Effect.mapError(storageError));

  const wakeParent = (
    child: Thread,
    task: Task,
    prompt: string,
  ): Effect.Effect<void, ThreadError> =>
    Effect.gen(function* () {
      if (task.notify) {
        const parent = yield* getThread(task.parentId, child.projectId);
        yield* submit(parent, { prompt }, { senderThreadId: child.id, wake: task });
      }
    });

  const lastOptions = Effect.fnUntraced(function* (thread: Thread) {
    const [last] = yield* database
      .select({ options: turns.options })
      .from(turns)
      .where(eq(turns.threadId, thread.id))
      .orderBy(desc(turns.createdAt), desc(sql`rowid`))
      .limit(1);
    return yield* Schema.decodeEffect(TurnOptions)(last?.options ?? thread.initialOptions ?? {});
  });
  /** Prepares the worktree unless an earlier turn did. A turn that cannot leaves it to the next one. */
  const ensurePrepared = Effect.fnUntraced(function* (
    thread: Thread,
    onStartup: Parameters<Run>[0]["onStartup"],
  ) {
    const own = eq(threads.id, thread.id);
    const [row] = yield* database
      .select({ prepared: threads.prepared })
      .from(threads)
      .where(own)
      .pipe(Effect.mapError(storageError));
    if (row?.prepared !== false) return;
    onStartup?.("workspace");
    yield* services.prepare(thread).pipe(Effect.mapError(workspaceError));
    yield* database
      .update(threads)
      .set({ prepared: true })
      .where(own)
      .pipe(Effect.mapError(storageError));
    onStartup?.("agent");
  });
  const runTurn = Effect.fn("Threads.submit")(function* (
    thread: Thread,
    { prompt, suggestNextPrompt, images: uploads, files: pointed, ...options }: TurnInput,
    {
      first,
      senderThreadId,
      wake,
      restart,
      queuedId,
      stored,
    }: {
      first?: boolean;
      senderThreadId?: ThreadId | undefined;
      wake?: Task;
      restart?: Restart;
      queuedId?: string;
      /**
       * The message's images when the thread already holds them, and its files once checked, as a
       * queued message's.
       */
      stored?: Stored | undefined;
    } = {},
  ) {
    const threadId = thread.id;
    const id = randomUUID();
    const images = stored
      ? stored.images
      : uploads?.length
        ? yield* services.images.save(threadId, uploads)
        : undefined;
    const files = stored
      ? stored.files
      : pointed?.length
        ? yield* TurnFiles.check(pointed)
        : undefined;
    let task = wake?.continuation;
    let completion: string | undefined;
    let failed = true;
    let applied: TurnOptions | undefined;
    const save = (
      messages: ReadonlyArray<Message>,
      sessionId: string | undefined,
      resumable: boolean,
    ) =>
      Effect.gen(function* () {
        const resume =
          (blockedAtShutdown
            ? continueAfterRestart && !blockedAtShutdown.has(threadId)
            : suspending.has(threadId)) &&
          resumable &&
          (!task || task.notify);
        const ended = outcome(messages);
        failed = ended.status === "failed";
        const result = task && ended;
        const taskState =
          task && resume
            ? "waiting"
            : task && tasks.finish(threadId, task, result?.status === "completed");
        // Work that the hub's stop cut off and that does not continue on its own needs the user.
        const cutOff =
          !!blockedAtShutdown &&
          ended.status === "interrupted" &&
          !resume &&
          (!task || task.notify);
        const owner = thread.parentThreadId && cutOff ? yield* listedThread(thread) : undefined;
        const unseen = thread.parentThreadId
          ? null
          : failed || cutOff
            ? "failed"
            : resumable || ended.status === "interrupted"
              ? null
              : "done";
        yield* database
          .transaction((tx) =>
            Effect.andThen(
              tx
                .update(turns)
                .set({
                  restart: resume ? (task ? "delegated" : "pending") : null,
                  sessionId: sessionId ?? null,
                  result: JSON.stringify(messages),
                  taskState,
                })
                .where(eq(turns.id, id)),
              tx
                .update(threads)
                .set({ activeAt: new Date().toISOString(), unseen })
                .where(eq(threads.id, threadId)),
            ),
          )
          .pipe(Effect.mapError(storageError));
        if (owner)
          yield* database
            .update(threads)
            .set({ unseen: "failed" })
            .where(eq(threads.id, owner.id))
            .pipe(Effect.mapError(storageError));
        yield* PubSub.publish(changes, thread.projectId);
        if (taskState === "finished" && result) completion = completionPrompt(threadId, result);
      });
    const accepted = yield* Deferred.make<"started" | "queued", ThreadError>();
    const incoming = !restart && !first && senderThreadId !== undefined;
    const permitted = () =>
      (!incoming && !restart) || !allows || allows(thread.provider, options.model);
    const disabled = () => problem("The recipient's provider or model is disabled.");
    const record = Effect.gen(function* () {
      if (incoming) {
        options = yield* lastOptions(thread);
        if (!wake && !permitted()) return yield* disabled();
        if (wake && !wake.notify) return yield* problem("The parent was stopped.");
      }
      options = { ...options, mode: options.mode ?? thread.initialOptions?.mode ?? "ask" };
      const turn = {
        id,
        threadId,
        prompt,
        images: images ?? null,
        files: files ?? null,
        restartOf: restart?.id,
        senderThreadId: senderThreadId ?? null,
        options,
        createdAt: new Date().toISOString(),
      };
      if (first) {
        yield* database.transaction((tx) =>
          Effect.andThen(
            tx.insert(threads).values({ ...thread, prepared: false }),
            tx.insert(turns).values(turn),
          ),
        );
        if (thread.parentThreadId) task = tasks.start(threadId, thread.parentThreadId);
      } else if (restart) {
        if (!(restart.requested || continueAfterRestart) || !permitted()) return yield* disabled();
        yield* database.transaction((tx) =>
          Effect.gen(function* () {
            const claimed = yield* tx
              .update(turns)
              .set({ restart: null })
              .where(and(eq(turns.id, restart.id), eq(turns.threadId, threadId), pending))
              .returning({ id: turns.id });
            if (!claimed.length) return yield* problem("This turn is no longer pending.");
            return yield* tx.insert(turns).values(turn);
          }),
        );
        // A pause keeps the task in memory, with what it still waits for.
        if (thread.parentThreadId && restart.kind === "delegated")
          task = tasks.get(threadId) ?? tasks.start(threadId, thread.parentThreadId);
      } else if (queuedId) {
        yield* cancelRestart(threadId);
        yield* database.transaction((tx) =>
          Effect.gen(function* () {
            const taken = yield* tx
              .delete(queuedMessages)
              .where(eq(queuedMessages.id, queuedId))
              .returning({ id: queuedMessages.id });
            if (!taken.length) return yield* sentError();
            return yield* tx.insert(turns).values(turn);
          }),
        );
      } else {
        yield* cancelRestart(threadId);
        yield* database.insert(turns).values(turn);
      }
      if (!first) {
        yield* database
          .update(threads)
          .set({ activeAt: turn.createdAt, unseen: null })
          .where(eq(threads.id, threadId));
        yield* PubSub.publish(changes, thread.projectId);
      }
      return id;
    }).pipe(Effect.mapError((e) => (e instanceof ThreadError ? e : storageError())));
    yield* RcMap.get(chats, threadId).pipe(
      Effect.flatMap((current) => {
        const turn = current.runTurn(
          thread,
          {
            prompt,
            ...(images && { images }),
            ...(files && { files }),
            ...(suggestNextPrompt && { suggestNextPrompt }),
            ...(restart && { restart: true }),
            ...(senderThreadId && { senderThreadId }),
          },
          (input) => {
            const started = Deferred.doneUnsafe(accepted, Effect.succeed("started"));
            if (wake && (!wake.notify || task?.remaining === 0))
              return Effect.fail(problem("The parent was stopped."));
            const ready =
              started && !wake ? Effect.succeed(thread) : verified(threadId, thread.projectId);
            return ready.pipe(
              Effect.tap(() => {
                if (task) tasks.enter(threadId, task);
                return restart?.ready ?? Effect.void;
              }),
              Effect.tap((recipient) => ensurePrepared(recipient, input.onStartup)),
              Effect.flatMap((recipient) => {
                if (!permitted() || (restart && !restart.requested && !continueAfterRestart))
                  return Effect.fail(disabled());
                const mentionable = input.prompt.includes("@")
                  ? listThreads(recipient)
                  : Effect.succeed([]);
                applied = options;
                turnOptions.set(threadId, applied);
                return mentionable.pipe(
                  Effect.flatMap((peers) =>
                    services.run({
                      ...input,
                      prompt: withMentions(input.prompt, peers),
                      thread: recipient,
                      ...options,
                      sessionId: restart?.sessionId ?? input.sessionId,
                    }),
                  ),
                );
              }),
            );
          },
          save,
          record,
          incoming ? () => Deferred.doneUnsafe(accepted, Effect.succeed("queued")) : undefined,
        );
        return Effect.andThen(
          turn,
          first && suggestNextPrompt && !senderThreadId ? current.awaitFirstWatcher : Effect.void,
        );
      }),
      Effect.scoped,
      Effect.andThen(() =>
        task && completion
          ? wakeParent(thread, task, completion).pipe(
              Effect.catch((error) => Effect.logWarning(error.reason)),
            )
          : Effect.void,
      ),
      Effect.andThen(() => advance(thread, failed)),
      // A turn that was refused changed nothing, so it leaves the queue as it was.
      Effect.onError(() =>
        Deferred.isDoneUnsafe(accepted) ? Effect.ignore(holdQueue(threadId)) : Effect.void,
      ),
      Effect.ensuring(
        Effect.sync(() => {
          if (applied && turnOptions.get(threadId) === applied) turnOptions.delete(threadId);
          if (task?.remaining === 0) tasks.release(threadId);
        }),
      ),
      Effect.onError((cause) => Deferred.failCause(accepted, cause)),
      Effect.forkIn(runs),
    );
    return yield* Deferred.await(accepted);
  });

  const submit = (thread: Thread, input: TurnInput, options?: Parameters<typeof runTurn>[2]) =>
    exclusive(
      thread.id,
      Effect.gen(function* () {
        if (options?.first) {
          if ((yield* getProject(thread.projectId)).paused) return yield* projectPausedError();
        } else if ((yield* getThread(thread.id)).paused) return yield* pausedError();
        return yield* runTurn(thread, input, options);
      }),
    );

  const existing = Effect.fnUntraced(function* (id: ThreadId) {
    const current = yield* RcMap.getOption(chats, id);
    if (Option.isSome(current)) return current.value;
    yield* getThread(id);
    return undefined;
  });
  const busy = (id: ThreadId) =>
    existing(id).pipe(
      Effect.map((current) => !!current?.busy()),
      Effect.scoped,
    );
  const publishQueue = (id: ThreadId) =>
    Effect.gen(function* () {
      const current = yield* existing(id);
      if (!current) return;
      current.setQueue(visibleQueue(yield* queuedFor(id)), !flowing.has(id));
    }).pipe(Effect.scoped);
  const holdQueue = (id: ThreadId) =>
    Effect.suspend(() => (flowing.delete(id) ? publishQueue(id) : Effect.void));
  const resumeQueue = (id: ThreadId) =>
    Effect.suspend(() => {
      if (flowing.has(id)) return Effect.void;
      flowing.add(id);
      return publishQueue(id);
    });
  /** Offers a message to the running turn, outside the thread's gate: an agent can be slow to answer. */
  const steer = (
    thread: Thread,
    prompt: string,
    stored?: Stored,
  ): Effect.Effect<Steered, ThreadError> =>
    Effect.gen(function* () {
      const current = yield* existing(thread.id);
      if (!current) return { taken: false };
      const peers = prompt.includes("@") ? yield* listThreads(thread) : [];
      return yield* current.steer(
        prompt,
        withMentions(prompt, peers),
        stored?.images,
        stored?.files,
      );
    }).pipe(Effect.scoped);
  const queuedRow = (threadId: ThreadId, id: string) =>
    and(eq(queuedMessages.threadId, threadId), eq(queuedMessages.id, id));
  /**
   * Takes a queued message out when the agent accepted it into its turn after all: it is in the
   * conversation. An edit made since stays, as a new message. Runs inside the thread's gate.
   */
  const acceptedLate = (threadId: ThreadId, id: string) =>
    Effect.gen(function* () {
      const offer = offers.get(id);
      if (!offer?.later || !Deferred.isDoneUnsafe(offer.later)) return false;
      if (!(yield* Deferred.await(offer.later))) return false;
      const taken = yield* database
        .delete(queuedMessages)
        .where(and(queuedRow(threadId, id), eq(queuedMessages.prompt, offer.prompt)))
        .returning({ id: queuedMessages.id })
        .pipe(Effect.mapError(storageError));
      return taken.length > 0;
    });
  /** Follows a queued message that the agent had not answered in time, until it answers. */
  const follow = (
    threadId: ThreadId,
    id: string,
    prompt: string,
    later: Deferred.Deferred<boolean>,
  ) =>
    Effect.suspend(() => {
      const offer = { prompt, later };
      offers.set(id, offer);
      return Deferred.await(later).pipe(
        Effect.flatMap((taken) =>
          taken
            ? exclusive(
                threadId,
                Effect.andThen(acceptedLate(threadId, id), publishQueue(threadId)),
              )
            : Effect.void,
        ),
        Effect.catch((error) => Effect.logWarning(error.reason)),
        Effect.ensuring(
          Effect.sync(() => {
            if (offers.get(id) === offer) offers.delete(id);
          }),
        ),
        Effect.forkIn(runs),
      );
    });
  const startQueued = (thread: Thread, row: typeof queuedMessages.$inferSelect) =>
    decodeInput({ ...row.options, prompt: row.prompt }).pipe(
      Effect.mapError(storageError),
      Effect.flatMap((input) =>
        runTurn(thread, input, {
          queuedId: row.id,
          stored: storedOf(row),
        }),
      ),
      Effect.andThen(publishQueue(thread.id)),
    );
  /**
   * Sends the next queued message once a turn has ended and nothing else is running. A failed turn
   * holds the queue. A stopped one already held it when the user stopped it, so a message sent
   * after the stop goes out.
   */
  const advance = (thread: Thread, failed: boolean): Effect.Effect<void> =>
    exclusive(
      thread.id,
      Effect.gen(function* () {
        if (failed) yield* holdQueue(thread.id);
        if (!flowing.has(thread.id) || (yield* busy(thread.id))) return;
        // The queue goes on after the turn that continues when the project resumes.
        const [interrupted] = yield* database
          .select({ id: turns.id })
          .from(turns)
          .where(and(eq(turns.threadId, thread.id), pending))
          .limit(1)
          .pipe(Effect.mapError(storageError));
        if (interrupted) return;
        let dropped = false;
        for (const next of yield* queuedFor(thread.id)) {
          dropped = yield* acceptedLate(thread.id, next.id);
          if (dropped) continue;
          const { thread: current, project } = yield* verifiedWorkspace(thread.id);
          if (project.paused) return;
          if (current.paused) yield* holdQueue(thread.id);
          else yield* startQueued(current, next);
          return;
        }
        if (dropped) yield* publishQueue(thread.id);
      }),
    ).pipe(
      Effect.catch((error) =>
        Effect.logWarning(error.reason).pipe(Effect.andThen(Effect.ignore(holdQueue(thread.id)))),
      ),
    );

  const restartLimitReached = Effect.fn("Threads.restartLimitReached")(function* (source: {
    createdAt: string;
    restartOf: string | null;
  }) {
    const since = Date.now() - restartWindowMs;
    let link = source;
    for (let count = 1; link.restartOf && Date.parse(link.createdAt) >= since; count++) {
      if (count >= maxRestarts) return true;
      const [previous] = yield* database
        .select({ createdAt: turns.createdAt, restartOf: turns.restartOf })
        .from(turns)
        .where(eq(turns.id, link.restartOf))
        .pipe(Effect.mapError(storageError));
      if (!previous) return true;
      link = previous;
    }
    return false;
  });

  /** Shows the user that a thread's work stopped before its end. */
  const reportCutOff = Effect.fn("Threads.reportCutOff")(function* (id: string) {
    const threadId = yield* Schema.decodeEffect(ThreadId)(id).pipe(Effect.mapError(storageError));
    const thread = yield* listedThread(yield* getThread(threadId));
    if (activeStatus(thread.id)) return;
    yield* database
      .update(threads)
      .set({ unseen: "failed" })
      .where(eq(threads.id, thread.id))
      .pipe(Effect.mapError(storageError));
    // A turn that started meanwhile shows its own state.
    if (activeStatus(thread.id)) return;
    activity.set(thread.id, { thread, status: "failed" });
    PubSub.publishUnsafe(updates, undefined);
  });

  /**
   * Continues interrupted turns with their own sessions. A turn that cannot continue is dropped, and
   * its thread says so.
   */
  const continueTurns = Effect.fn("Threads.continueTurns")(function* (
    where: SQL | undefined,
    { enabled, requested }: { readonly enabled: boolean; readonly requested: boolean },
  ) {
    const rows = yield* database
      .select({
        id: turns.id,
        threadId: turns.threadId,
        sessionId: turns.sessionId,
        kind: turns.restart,
        options: turns.options,
        restartOf: turns.restartOf,
        createdAt: turns.createdAt,
      })
      .from(turns)
      .innerJoin(threads, eq(turns.threadId, threads.id))
      .innerJoin(projects, eq(threads.projectId, projects.id))
      .where(and(pending, where))
      .orderBy(threads.createdAt, sql`threads.rowid`)
      .pipe(Effect.mapError(storageError));
    const admitted = yield* Deferred.make<void>();
    const ready = Deferred.await(admitted);
    yield* Effect.forEach(
      rows,
      (row) => {
        const resume = Effect.gen(function* () {
          if (!enabled) return "restart.disabled" as const;
          if (!row.sessionId || !row.kind) return "restart.failed" as const;
          if (!requested && (yield* restartLimitReached(row))) return "restart.limited" as const;
          const threadId = yield* Schema.decodeEffect(ThreadId)(row.threadId);
          const options = yield* Schema.decodeUnknownEffect(TurnOptions)(row.options);
          const recipient = yield* verified(threadId);
          yield* submit(
            recipient,
            { ...options, prompt: restartPrompt },
            { restart: { id: row.id, sessionId: row.sessionId, kind: row.kind, ready, requested } },
          );
          return "restart.started" as const;
        });
        return Effect.gen(function* () {
          const event = yield* resume.pipe(Effect.orElseSucceed(() => "restart.failed" as const));
          if (event !== "restart.started") {
            yield* database.update(turns).set({ restart: null }).where(eq(turns.id, row.id));
            yield* reportCutOff(row.threadId);
          }
          yield* log(event);
        }).pipe(
          Effect.catch(() => log("restart.failed")),
          Effect.withSpan("Threads.restart", { attributes: { threadId: row.threadId } }),
        );
      },
      { discard: true },
    ).pipe(Effect.ensuring(Deferred.succeed(admitted, undefined)));
  });

  let synced = false;
  const syncRestarts = Effect.fn("Threads.syncRestarts")(
    function* (enabled: boolean) {
      continueAfterRestart = enabled;
      if (synced) return;
      synced = true;
      // The turns of a paused project wait for its resume, whatever the setting.
      yield* continueTurns(eq(projects.paused, false), { enabled, requested: false });
    },
    Effect.catch(() => log("restart.failed")),
  );

  const sendMessage = Effect.fn("Threads.send")(function* ({
    threadId,
    followUp,
    ...input
  }: TurnInput & { threadId: ThreadId; followUp?: FollowUp }) {
    if (isBlank(input)) return yield* problem("Enter a message.");
    const thread = yield* verified(threadId);
    const { prompt, images: uploads, files: pointed, ...options } = input;
    // A message that waits or joins a turn stores its images first, so they stay with it.
    let stored: Stored | undefined;
    const queue = (later?: Deferred.Deferred<boolean>) =>
      Effect.gen(function* () {
        const id = randomUUID();
        yield* database
          .insert(queuedMessages)
          .values({
            id,
            threadId,
            prompt,
            images: stored?.images ?? null,
            files: stored?.files ?? null,
            options,
            createdAt: new Date().toISOString(),
          })
          .pipe(Effect.mapError(storageError));
        if (later) yield* follow(threadId, id, prompt, later);
        yield* publishQueue(threadId);
      });
    /**
     * Starts a turn, or queues the message behind the running one, unless that turn can be offered
     * it. A message that is accepted releases a held queue, and one that is refused does not.
     */
    const offered = yield* exclusive(
      threadId,
      Effect.gen(function* () {
        if ((yield* getThread(threadId)).paused) return yield* pausedError();
        if (!followUp || !(yield* busy(threadId))) {
          yield* runTurn(thread, input);
          yield* resumeQueue(threadId);
          return false;
        }
        stored = {
          images: uploads?.length ? yield* services.images.save(threadId, uploads) : undefined,
          files: pointed?.length ? yield* TurnFiles.check(pointed) : undefined,
        };
        yield* resumeQueue(threadId);
        if (followUp === "steer" && joins(thread, options)) return true;
        yield* queue();
        return false;
      }),
    );
    if (!offered) return undefined;
    const { taken, later } = yield* steer(thread, prompt, stored);
    if (taken) return undefined;
    // The agent did not take it. A queue held since, as by a stop, keeps the message and starts nothing.
    return yield* exclusive(
      threadId,
      Effect.gen(function* () {
        if ((yield* getThread(threadId)).paused) return yield* pausedError();
        if (later && Deferred.isDoneUnsafe(later) && (yield* Deferred.await(later)))
          return undefined;
        if (flowing.has(threadId) && !(yield* busy(threadId))) {
          yield* runTurn(thread, input, { stored });
          return undefined;
        }
        yield* queue(later);
        return undefined;
      }),
    );
  });
  /** Sends what the user decided outside the chat, with the options of the thread's last turn. */
  const tell = Effect.fn("Threads.tell")(function* (threadId: ThreadId, prompt: string) {
    const thread = yield* getThread(threadId);
    const options = yield* lastOptions(thread).pipe(Effect.mapError(storageError));
    if (allows && !allows(thread.provider, options.model))
      return yield* problem("This thread's provider or model is disabled.");
    return yield* sendMessage({ ...options, threadId, prompt, followUp: "steer" });
  });
  const editQueuedMessage = ({
    threadId,
    id,
    prompt,
  }: {
    threadId: ThreadId;
    id: string;
    prompt: string;
  }) =>
    exclusive(
      threadId,
      Effect.gen(function* () {
        if (!prompt.trim()) return yield* problem("Enter a message.");
        const saved = yield* database
          .update(queuedMessages)
          .set({ prompt })
          .where(queuedRow(threadId, id))
          .returning({ id: queuedMessages.id })
          .pipe(Effect.mapError(storageError));
        if (!saved.length) return yield* sentError();
        return yield* publishQueue(threadId);
      }),
    );
  /** Takes a message out of the queue. It fails when the message already left, so a caller that takes it back knows. */
  const removeQueuedMessage = ({ threadId, id }: { threadId: ThreadId; id: string }) =>
    exclusive(
      threadId,
      Effect.gen(function* () {
        const removed = yield* database
          .delete(queuedMessages)
          .where(queuedRow(threadId, id))
          .returning({ id: queuedMessages.id })
          .pipe(Effect.mapError(storageError));
        if (!removed.length) return yield* sentError();
        return yield* publishQueue(threadId);
      }),
    );
  /** Sends a queued message now: into the running turn, or as a new turn when none runs. */
  const sendQueuedMessage = Effect.fn("Threads.sendQueued")(function* ({
    threadId,
    id,
  }: {
    threadId: ThreadId;
    id: string;
  }) {
    const thread = yield* verified(threadId);
    /**
     * Starts the message as a turn, or returns it when the running turn can be offered it. The
     * first try releases a held queue. The second, after the agent did not take the message, keeps
     * a hold made since, as by a stop, and starts nothing.
     */
    const place = (first: boolean) =>
      exclusive(
        threadId,
        Effect.gen(function* () {
          if ((yield* getThread(threadId)).paused) return yield* pausedError();
          const queued = yield* queuedFor(threadId);
          const row = queued.find((entry) => entry.id === id);
          if (!row) return yield* sentError();
          if (yield* acceptedLate(threadId, id)) {
            yield* publishQueue(threadId);
            return undefined;
          }
          if ((first || flowing.has(threadId)) && !(yield* busy(threadId))) {
            yield* startQueued(thread, row);
            yield* resumeQueue(threadId);
            return undefined;
          }
          if (first) {
            yield* resumeQueue(threadId);
            if (!offers.has(id) && joins(thread, row.options)) {
              offers.set(id, { prompt: row.prompt });
              return row;
            }
          }
          // An agent that cannot take it now gets it first when the turn ends.
          yield* database
            .update(queuedMessages)
            .set({ createdAt: new Date(Date.parse(queued[0]!.createdAt) - 1).toISOString() })
            .where(queuedRow(threadId, id))
            .pipe(Effect.mapError(storageError));
          yield* publishQueue(threadId);
          return undefined;
        }),
      );
    const row = yield* place(true);
    if (!row) return;
    const { taken, later } = yield* steer(thread, row.prompt, storedOf(row)).pipe(
      Effect.onError(() => Effect.sync(() => offers.delete(id))),
    );
    if (later) yield* follow(threadId, id, row.prompt, later);
    else offers.delete(id);
    if (taken)
      yield* exclusive(
        threadId,
        database
          .delete(queuedMessages)
          .where(queuedRow(threadId, id))
          .pipe(Effect.mapError(storageError), Effect.andThen(publishQueue(threadId))),
      );
    else yield* place(false);
  });

  const generateTitle = Effect.fn("Threads.generateTitle")(function* (
    thread: Thread,
    project: Project,
    { prompt, images: uploads }: Content,
    textModel?: TextModel,
  ) {
    let images: ReadonlyArray<TurnImage> | undefined;
    if (!prompt.trim()) {
      // A file's name is already the title. Its path says nothing more to a model.
      if (!uploads?.length) return;
      // The first turn stored these images, so this only finds them again.
      images = yield* services.images.save(thread.id, uploads);
    }
    const result = yield* services
      .generateTitle(
        textModel?.provider ?? thread.provider,
        project.name,
        prompt,
        textModel?.model,
        textModel?.effort,
        images && { threadId: thread.id, images },
      )
      .pipe(Effect.timeout("30 seconds"));
    const title = shortTitle(result);
    if (!title || title === "New thread") return;
    const save = (branch: string) =>
      database
        .update(threads)
        .set({ title, branch })
        .where(eq(threads.id, thread.id))
        .pipe(Effect.asVoid, Effect.mapError(storageError));
    yield* withBranch(
      thread.id,
      services.rename(project, thread, title, save).pipe(Effect.catch(() => save(thread.branch))),
    );
    yield* PubSub.publish(changes, thread.projectId);
  });

  /** A thread being created or an asset upload holds one permit. Deleting the project takes all. */
  const projectWork = yield* RcMap.make({ lookup: (_id: ProjectId) => Semaphore.make(allWork) });
  const holdWork = <A, E, R>(id: ProjectId, permits: number, action: Effect.Effect<A, E, R>) =>
    RcMap.get(projectWork, id).pipe(
      Effect.flatMap((held) => held.withPermits(permits)(action)),
      Effect.scoped,
    );
  const prepareThread = Effect.fn("Threads.prepare")(
    function* (
      {
        projectId,
        provider: requestedProvider,
        textModel,
        ...input
      }: (PreparedThread & { textModel?: never }) | FirstTurn,
      launch?: Launch,
    ) {
      const first = "prompt" in input;
      if (first && isBlank(input)) return yield* problem("Enter a message.");
      const title = first ? firstTitle(input) : input.title.trim();
      if (!title) return yield* problem("Give this thread a name.");
      const project = yield* getProject(projectId);
      if (project.paused) return yield* projectPausedError();
      const choice = projectModel(project);
      const provider = requestedProvider ?? choice?.provider ?? "claude";
      const defaults = choice?.provider === provider ? choice : undefined;
      const id = ThreadId.make(randomUUID());
      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const tree = yield* restore(services.create(project, id, first ? "thread" : title)).pipe(
            Effect.mapError(workspaceError),
          );
          const createdAt = new Date().toISOString();
          const thread: Thread = {
            id,
            paused: false,
            parentThreadId: launch?.parentThreadId ?? null,
            projectId,
            title,
            initialOptions: first
              ? Struct.omit(input, ["prompt", "suggestNextPrompt", "images", "files"])
              : defaults
                ? Struct.omit(defaults, ["provider"])
                : null,
            provider,
            defaultModel: defaults?.model ?? null,
            createdAt,
            activeAt: first ? createdAt : null,
            ...tree,
          };
          const save = first
            ? restore(services.verify(project, thread)).pipe(
                Effect.mapError(workspaceError),
                Effect.andThen(
                  submit(thread, input, { first: true, senderThreadId: launch?.senderThreadId }),
                ),
              )
            : database
                .insert(threads)
                .values({ ...thread, prepared: false })
                .pipe(Effect.mapError(storageError), Effect.asVoid);
          yield* save.pipe(
            Effect.onError(() =>
              services
                .discard(project, id, tree)
                .pipe(Effect.catch((error) => Effect.logWarning(error.message))),
            ),
          );
          yield* PubSub.publish(changes, projectId);
          if (first)
            yield* generateTitle(thread, project, input, textModel).pipe(
              Effect.ignore,
              Effect.forkIn(lifetime),
            );
          return thread;
        }),
      );
    },
    (action, { projectId }, _launch?: Launch) => holdWork(projectId, 1, action),
  );

  /** A subagent takes the permission mode of its parent's latest turn over the one in `input`. */
  const launchFromThread = Effect.fn("Threads.launchFromThread")(function* (
    input: FirstTurn,
    launch: Launch,
  ) {
    if (!launch.parentThreadId) return yield* prepareThread(input, launch);
    const parent = yield* getThread(launch.parentThreadId, input.projectId);
    const { mode = input.mode } = yield* lastOptions(parent).pipe(Effect.mapError(storageError));
    return yield* prepareThread({ ...input, ...(mode && { mode }) }, launch);
  });

  const watchThread = ({ threadId }: { threadId: ThreadId }) =>
    Stream.unwrap(
      Effect.gen(function* () {
        if (!(yield* RcMap.has(chats, threadId))) yield* getThread(threadId);
        return (yield* RcMap.get(chats, threadId)).watch;
      }),
    );

  const interrupt = ({ threadId }: { threadId: ThreadId }) =>
    existing(threadId).pipe(
      Effect.tap(() => Effect.sync(() => tasks.stop(threadId))),
      Effect.tap(() => holdQueue(threadId)),
      Effect.flatMap((current) => current?.interrupt ?? Effect.void),
      Effect.tap(() => cancelRestart(threadId)),
      Effect.scoped,
    );
  /**
   * Stops the thread's turn and waits for it to end. Then closes the thread's Studio and compiler,
   * and ends the commands the agent left running.
   */
  const drain = Effect.fn("Threads.drain")(function* (
    { id: threadId, folder }: Thread,
    how: "interrupt" | "suspend",
  ) {
    const endLeftovers = yield* Effect.promise(() => leftovers(folder));
    yield* existing(threadId).pipe(
      Effect.flatMap((current) =>
        current
          ? Effect.andThen(
              current[how],
              current.watch.pipe(
                Stream.filter((state) => !state.running),
                Stream.runHead,
              ),
            )
          : Effect.void,
      ),
      Effect.scoped,
      Effect.andThen(release(threadId)),
      Effect.ensuring(Effect.promise(endLeftovers)),
    );
  });
  const setPaused =
    (paused: boolean) =>
    ({ threadId }: { threadId: ThreadId }) =>
      exclusive(
        threadId,
        Effect.gen(function* () {
          const thread = yield* getThread(threadId);
          if (thread.paused !== paused) {
            yield* database
              .update(threads)
              .set({ paused })
              .where(eq(threads.id, threadId))
              .pipe(Effect.mapError(storageError));
            yield* PubSub.publish(changes, thread.projectId);
          }
          if (paused) {
            yield* holdQueue(threadId);
            tasks.stop(threadId);
            yield* cancelRestart(threadId);
            yield* drain(thread, "interrupt");
          }
        }),
      );
  const suspend = (thread: Thread) =>
    exclusive(
      thread.id,
      Effect.sync(() => suspending.add(thread.id)).pipe(
        Effect.andThen(drain(thread, "suspend")),
        Effect.ensuring(Effect.sync(() => suspending.delete(thread.id))),
      ),
    );
  const projectGates = yield* RcMap.make({ lookup: (_id: ProjectId) => Semaphore.make(1) });
  /**
   * Pausing stops every agent, Studio and compiler of the project. Resuming continues the turns it
   * stopped, also after a restart. A thread the user paused on its own stays paused.
   */
  const changeProjectPause = Effect.fnUntraced(function* (projectId: ProjectId, paused: boolean) {
    const saved = yield* database
      .update(projects)
      .set({ paused })
      .where(eq(projects.id, projectId))
      .returning({ id: projects.id })
      .pipe(Effect.mapError(storageError));
    if (!saved.length) return yield* problem("This project no longer exists.");
    yield* PubSub.publish(changes, projectId);
    const all = yield* listThreads({ projectId });
    if (paused) {
      // One Studio that does not close must not leave the other threads running.
      const results = yield* Effect.forEach(all, (thread) => Effect.exit(suspend(thread)), {
        concurrency: "unbounded",
      });
      return yield* results.find(Exit.isFailure) ?? Effect.void;
    }
    yield* continueTurns(eq(projects.id, projectId), { enabled: true, requested: true });
    return yield* Effect.forEach(
      all.filter(({ id }) => flowing.has(id)),
      (thread) => advance(thread, false),
      { discard: true },
    );
  });
  const withProject = <A, R>(id: ProjectId, action: Effect.Effect<A, ThreadError, R>) =>
    RcMap.get(projectGates, id).pipe(
      Effect.flatMap((gate) => gate.withPermits(1)(Effect.uninterruptible(action))),
      Effect.scoped,
    );
  const setProjectPaused =
    (paused: boolean) =>
    ({ projectId }: { projectId: ProjectId }) =>
      withProject(projectId, changeProjectPause(projectId, paused));
  /**
   * Stops everything the project runs, then erases it with nothing able to start. A deletion that
   * fails leaves the project paused.
   */
  const deleteProject = <R>(
    projectId: ProjectId,
    erase: (project: Project, ids: ReadonlyArray<ThreadId>) => Effect.Effect<void, ThreadError, R>,
  ) => {
    const eraseStopped = Effect.gen(function* () {
      const project = yield* getProject(projectId);
      const ids = (yield* listThreads({ projectId })).map(({ id }) => id);
      yield* erase(project, ids);
      for (const id of ids) {
        activity.delete(id);
        flowing.delete(id);
        tasks.release(id);
      }
      PubSub.publishUnsafe(updates, undefined);
      yield* PubSub.publish(changes, projectId);
      return ids;
    });
    return withProject(
      projectId,
      Effect.andThen(
        changeProjectPause(projectId, true),
        holdWork(projectId, allWork, eraseStopped),
      ),
    ).pipe(Effect.withSpan("Threads.deleteProject"));
  };
  const sendFromThread = Effect.fn("Threads.sendFromThread")(function* (
    projectId: ProjectId,
    sender: ThreadId,
    recipient: ThreadId,
    message: string,
  ) {
    if (sender === recipient) return yield* problem("Choose a different thread.");
    return yield* submit(
      yield* verified(recipient, projectId),
      { prompt: message },
      { senderThreadId: sender },
    );
  });
  const listAgents = Effect.fn("Threads.listAgents")(function* (projectId: ProjectId) {
    const all = yield* listThreads({ projectId });
    return all.map(({ id, title, provider, parentThreadId, initialOptions, paused }) => ({
      threadId: id,
      title,
      provider,
      parentThreadId: parentThreadId ?? null,
      initialModel: initialOptions?.model ?? null,
      status: paused ? "paused" : (activeStatus(id) ?? "idle"),
    }));
  });
  const readThread = Effect.fn("Threads.readThread")(function* (
    projectId: ProjectId,
    id: ThreadId,
    before?: string,
  ) {
    const thread = yield* getThread(id, projectId);
    const page = yield* history(id, before);
    const status = thread.paused ? "paused" : (activeStatus(id) ?? "idle");
    const messages = page.messages.flatMap(({ kind, text, senderThreadId }) =>
      transcriptKinds.has(kind) ? [{ kind, text, ...(senderThreadId && { senderThreadId }) }] : [],
    );
    const last = messages.at(-1);
    if (!before && status !== "idle" && status !== "paused" && last?.text === stoppedEarly)
      messages[messages.length - 1] = { kind: "notice", text: "This turn is still running." };
    return { threadId: id, title: thread.title, status, messages, before: page.before };
  });
  const taskResult = sql<
    string | null
  >`CASE WHEN ${turns.taskState} = 'waiting' THEN NULL ELSE ${turns.result} END`;
  const taskStatus = Effect.fn("Threads.taskStatus")(function* (
    projectId: ProjectId,
    parent: ThreadId,
    child: ThreadId,
  ) {
    const [task] = yield* database
      .select({ result: taskResult })
      .from(turns)
      .innerJoin(threads, eq(threads.id, turns.threadId))
      .where(
        and(
          eq(threads.projectId, projectId),
          eq(threads.parentThreadId, parent),
          eq(threads.id, child),
        ),
      )
      .orderBy(desc(eq(turns.taskState, "finished")), turns.createdAt, sql`turns.rowid`)
      .limit(1)
      .pipe(Effect.mapError(storageError));
    if (!task) return yield* problem("No delegated task with that ID belongs to this thread.");
    if (task.result === null)
      return { status: tasks.has(child) ? (activeStatus(child) ?? "working") : "interrupted" };
    return outcome(yield* decodeTurn(task.result).pipe(Effect.mapError(storageError)));
  });
  const respond = ({
    threadId,
    requestId,
    allow,
  }: {
    threadId: ThreadId;
    requestId: string;
    allow: boolean;
  }) =>
    exclusive(
      threadId,
      Effect.gen(function* () {
        if ((yield* getThread(threadId)).paused) return yield* pausedError();
        return yield* existing(threadId).pipe(
          Effect.flatMap(
            (current) =>
              current?.respond(requestId, allow) ??
              Effect.fail(problem("This permission request has expired.")),
          ),
          Effect.scoped,
        );
      }),
    );
  const ends = ["done", "failed"] as const;
  const unseen = yield* database
    .select({ ...threadFields, unseen: threads.unseen })
    .from(threads)
    .innerJoin(projects, eq(threads.projectId, projects.id))
    .where(isNotNull(threads.unseen))
    .pipe(Effect.mapError(storageError));
  for (const thread of yield* decodeThreads(unseen).pipe(Effect.mapError(storageError))) {
    const status = ends.find((end) => unseen.find(({ id }) => id === thread.id)?.unseen === end);
    if (status) activity.set(thread.id, { thread, status });
  }
  const markThreadSeen = Effect.fn("Threads.markSeen")(function* ({
    threadId,
  }: {
    threadId: ThreadId;
  }) {
    if (activeStatus(threadId)) return;
    yield* database
      .update(threads)
      .set({ unseen: null })
      .where(eq(threads.id, threadId))
      .pipe(Effect.mapError(storageError));
    // A turn that started meanwhile shows its own state.
    if (!activeStatus(threadId) && activity.delete(threadId))
      PubSub.publishUnsafe(updates, undefined);
  });
  return {
    getProject,
    markThreadSeen,
    syncRestarts,
    verified,
    verifiedWorkspace,
    createThread: (input: PreparedThread) => prepareThread(input),
    listThreads,
    searchThreads: ({ projectId, query }: { projectId: ProjectId; query: string }) =>
      searchMessages(sqlite, projectId, query).pipe(
        Effect.mapError(() => problem("Could not search thread messages.")),
      ),
    startThread: (input: FirstTurn) => prepareThread(input),
    agents: {
      launch: launchFromThread,
      sendFromThread,
      listAgents,
      readThread,
      taskStatus,
    },
    watchThreads,
    watchThreadAlerts: () => watchThreadAlerts,
    watchThreadActivity: () => watchThreadActivity,
    watchThread,
    readHistory,
    turnImage: ({
      threadId,
      imageId,
      thumbnail,
    }: {
      threadId: ThreadId;
      imageId: string;
      thumbnail?: true;
    }) =>
      getThread(threadId).pipe(Effect.andThen(services.images.url(threadId, imageId, thumbnail))),
    sendMessage,
    tell,
    editQueuedMessage,
    removeQueuedMessage,
    sendQueuedMessage,
    pauseThread: setPaused(true),
    resumeThread: setPaused(false),
    pauseProject: setProjectPaused(true),
    resumeProject: setProjectPaused(false),
    deleteProject,
    holdProject: <A, E, R>(id: ProjectId, action: Effect.Effect<A, E, R>) =>
      holdWork(id, 1, action),
    interrupt,
    respond,
  };
});
