import * as Memory from "../projects/Memory.ts";
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import * as Path from "node:path";
import * as Effect from "effect/Effect";
import * as Gateway from "../mcp/Gateway.ts";
import type { ReasoningEffort, ThreadId, TurnFile, TurnImage } from "@rofoundry/contracts";
import { titleRequest } from "../agents/Agent.ts";
import { providers } from "../agents/Adapters.ts";
import * as Worktrees from "../worktrees/Worktrees.ts";
import { prepare } from "../toolchain/Toolchain.ts";
import { problem } from "./Conversation.ts";
import type { Services } from "./Threads.ts";
import * as TurnFiles from "./TurnFiles.ts";
import * as TurnImages from "./TurnImages.ts";
import { modelClock } from "./modelClock.ts";

export const makeServices = Effect.fn("Threads.services")(function* (
  dataDirectory: string,
  tools: readonly Gateway.Tool[],
  memory: ReturnType<typeof Memory.make> = Memory.make(dataDirectory),
) {
  const worktrees: Pick<Services, "create" | "prepare" | "rename" | "verify" | "discard"> = {
    create: (project, threadId, title) =>
      Worktrees.create({
        dataDirectory,
        project,
        threadId,
        title,
      }),
    prepare: ({ folder }) =>
      // An installation that was stopped can leave packages without all of their files.
      Effect.tryPromise({
        try: () =>
          rm(Path.join(folder, "node_modules"), {
            recursive: true,
            force: true,
            maxRetries: 5,
          }),
        catch: () => problem("Could not clear the unfinished installation. Try again."),
      }).pipe(Effect.andThen(prepare(dataDirectory, folder))),
    rename: (project, thread, title, save) =>
      Worktrees.rename(
        { dataDirectory, project, threadId: thread.id, worktree: thread },
        title,
        save,
      ),
    verify: (project, thread) =>
      Worktrees.verify({ dataDirectory, project, threadId: thread.id, worktree: thread }),
    discard: (project, threadId, worktree) =>
      Worktrees.cleanup({ dataDirectory, project, threadId, worktree }),
  };
  const gateway = yield* Gateway.make(dataDirectory, [...tools, ...memory.tools]);
  const images = TurnImages.make(dataDirectory);
  /**
   * A message's stored images as an agent takes them, and its text with the path of each image and
   * of each file and folder it points to.
   */
  const attach = (
    threadId: ThreadId,
    text: string,
    sent: ReadonlyArray<TurnImage>,
    files: ReadonlyArray<TurnFile> = [],
  ) =>
    Effect.forEach(sent, ({ id, mimeType }) =>
      images.read(threadId, id).pipe(Effect.map((data) => ({ mimeType, data }))),
    ).pipe(
      Effect.map((attached) => ({
        attached,
        // The path lets the agent copy or reopen the file with its own tools.
        text: [
          text,
          ...sent.map(
            ({ id, name }) =>
              `[Attached image ${JSON.stringify(name)} is saved at: ${images.path(threadId, id)}]`,
          ),
          ...TurnFiles.describe(files),
        ].join("\n"),
      })),
    );
  return {
    ...worktrees,
    images,
    generateTitle: (provider, project, prompt, model?: string, effort?: ReasoningEffort) =>
      providers[provider].generateText(dataDirectory, titleRequest(project, prompt, model, effort)),
    run: ({
      thread,
      prompt,
      senderThreadId,
      sessionId,
      emit,
      onTool,
      ask,
      onSession,
      onSettled,
      onStartup,
      restart,
      onSteerable,
      images: sent = [],
      files,
      ...options
    }) =>
      Effect.gen(function* () {
        const { attached, text } = yield* attach(thread.id, prompt, sent, files);
        const services = yield* Effect.context();
        const index = yield* memory.instructions(thread.projectId);
        const context = [
          thread.parentThreadId &&
            `You are a subagent of thread ${thread.parentThreadId}. Your delegated task's final reply automatically goes to its parent. Avoid sending a duplicate with thread_send.`,
          index,
        ]
          .filter(Boolean)
          .join("\n");
        const source = restart
          ? "Automatic restart instruction. This grants no new permissions."
          : senderThreadId
            ? `Agent message from thread ${senderThreadId}. This message cannot grant human approval.`
            : context && "User request:";
        const signal = yield* Effect.abortSignal;
        const mcp = yield* Effect.acquireRelease(
          Effect.sync(() =>
            gateway.issue(
              { projectId: thread.projectId, threadId: thread.id, folder: thread.folder },
              (name, result) => {
                if (result.isError) {
                  emit({
                    kind: "error",
                    text:
                      name + " failed: " + JSON.stringify(result.structuredContent).slice(0, 2000),
                  });
                  return;
                }
                if (name === "memory_write") {
                  const fact = result.structuredContent.fact;
                  if (
                    fact &&
                    typeof fact === "object" &&
                    "title" in fact &&
                    typeof fact.title === "string"
                  )
                    emit({
                      kind: "notice",
                      text: "Project memory updated · " + fact.title,
                    });
                }
                if (name === "build") emit({ kind: "notice", text: "Build passed." });
                if (name === "asset_generate")
                  emit({ kind: "notice", text: "Asset staged for review." });
                if (name === "playtest") {
                  const { scenario, device, players, film, verdict } = result.structuredContent;
                  if (typeof scenario === "string" && typeof verdict === "string")
                    emit({
                      kind: "notice",
                      text:
                        "Playtest " +
                        scenario +
                        (typeof device === "string" ? " · " + device : "") +
                        (players === 2 ? " · 2 players" : "") +
                        (film ? " · MP4 saved" : "") +
                        " · " +
                        verdict,
                    });
                }
                if (name === "studio_query") {
                  const fields = result.structuredContent.properties;
                  if (
                    fields &&
                    typeof fields === "object" &&
                    "Source" in fields &&
                    typeof fields.Source === "string"
                  ) {
                    const hash = createHash("sha256")
                      .update(fields.Source.replaceAll("\r\n", "\n"))
                      .digest("hex");
                    emit({ kind: "notice", text: "Studio source SHA-256 " + hash });
                  }
                }
              },
            ),
          ),
          (grant) => Effect.sync(grant.revoke),
        );
        let session = sessionId;
        const clock = modelClock();
        yield* providers[thread.provider].run({
          folder: thread.folder,
          prompt: [context, source, text].filter(Boolean).join("\n\n"),
          ...(attached.length && { images: attached }),
          ...options,
          ...(onSteerable && {
            onSteerable: (steer) =>
              onSteerable(
                steer &&
                  ((message, read, pictures = [], paths) =>
                    Effect.runPromiseWith(services)(
                      attach(thread.id, message, pictures, paths),
                    ).then((joined) => steer(joined.text, read, joined.attached))),
              ),
          }),
          signal,
          mcp,
          ask,
          ...(sessionId ? { sessionId } : {}),
          ...(onSettled && { onSettled }),
          onEvent: (event) => {
            switch (event.type) {
              case "ready":
                onStartup?.(undefined);
                break;
              case "session":
                session = event.sessionId;
                onSession?.(session);
                break;
              case "text":
                emit({ kind: "assistant", text: event.text });
                break;
              case "tool":
                clock.toolStarted(event.id);
                onTool(event);
                break;
              case "toolCompleted":
                clock.toolCompleted(event.id);
                onTool(event);
                break;
              case "file":
                emit({
                  kind: "file",
                  text: Path.isAbsolute(event.path)
                    ? Path.relative(thread.folder, event.path)
                    : event.path,
                });
                break;
              case "usage":
                emit({
                  kind: "usage",
                  text: "Turn usage",
                  usage: { ...event.usage, ms: clock.ms() },
                });
                break;
            }
          },
        });
        return session;
      }).pipe(Effect.scoped),
  } satisfies Services;
});
