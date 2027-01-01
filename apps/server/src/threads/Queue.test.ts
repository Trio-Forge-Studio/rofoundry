import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assert, it } from "@effect/vitest";
import { vi } from "vitest";
import { type Conversation, ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as Database from "../persistence/Database.ts";
import { projects, queuedMessages, threads } from "../persistence/schema.ts";
import { problem, steerWait, type ThreadSteer } from "./Conversation.ts";
import { outcome, unreadNotice } from "./Delegation.ts";
import { make, type Services } from "./Threads.ts";
import * as TurnImages from "./TurnImages.ts";

const database = Database.layer({
  filename: ":memory:",
  migrationsFolder: resolve(import.meta.dirname, "../../drizzle"),
});
const projectId = ProjectId.make("game");
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const picture = { name: "bug.png", data: png };
const notes = { name: "notes.png", data: Buffer.from("not an image").toString("base64") };
const services: Omit<Services, "images"> = {
  create: (_, id, title) => Effect.succeed({ folder: id, branch: title, baseCommit: "base" }),
  prepare: () => Effect.void,
  rename: (_, _thread, title, save) => save(title),
  verify: () => Effect.void,
  discard: () => Effect.void,
  generateTitle: () => Effect.die("Unexpected title request"),
  run: () => Effect.die("Unexpected turn"),
};

/** A thread whose agent holds the "work" turn open until `finish` and answers every other prompt. */
const setup = Effect.gen(function* () {
  const db = yield* Database.Database;
  yield* db
    .insert(projects)
    .values({ id: projectId, name: "Game", folder: "game", createdAt: "0" });
  const threadId = ThreadId.make(randomUUID());
  yield* db.insert(threads).values({
    id: threadId,
    projectId,
    title: "Test",
    folder: "tree",
    branch: "test",
    baseCommit: "base",
    createdAt: "0",
  });
  const home = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "rofoundry-queue-"))),
    (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true, maxRetries: 3 })),
  );
  const images = TurnImages.make(home);
  const prompts: string[] = [];
  const steered: string[] = [];
  /** The names of the images each turn and each steered message carried. */
  const pictures: string[][] = [];
  /** The paths of the files and folders each turn and each steered message pointed to. */
  const pointed: string[][] = [];
  const agent = {
    started: yield* Deferred.make<void>(),
    finish: yield* Deferred.make<void>(),
    takesMessages: true,
    takesImages: true,
    reads: true,
    fails: false,
    /** When set, the agent answers a message it is offered with this promise. */
    answer: undefined as Promise<void> | undefined,
    offered: yield* Deferred.make<void>(),
    steerable: undefined as ((steer: ThreadSteer | undefined) => void) | undefined,
  };
  const run: Services["run"] = ({ prompt, emit, onSteerable, images: sent = [], files = [] }) =>
    Effect.gen(function* () {
      prompts.push(prompt);
      pictures.push(sent.map((image) => image.name));
      pointed.push(files.map((file) => file.path));
      if (prompt === "fail") return yield* problem("No reply");
      if (prompt === "work") {
        agent.steerable = onSteerable;
        if (agent.takesMessages)
          onSteerable?.((text, read, attached = [], paths = []) => {
            if (attached.length && !agent.takesImages)
              return Promise.reject(new Error("No images in a running turn"));
            steered.push(text);
            pictures.push(attached.map((image) => image.name));
            pointed.push(paths.map((file) => file.path));
            if (agent.reads) read();
            Deferred.doneUnsafe(agent.offered, Effect.void);
            return agent.answer ?? Promise.resolve();
          });
        yield* Deferred.succeed(agent.started, undefined);
        yield* Deferred.await(agent.finish);
        if (agent.fails) return yield* problem("No reply");
      }
      emit({ kind: "assistant", text: "Did " + prompt });
      return "session";
    });
  const service = yield* make({ ...services, images, run });
  const watch = service.watchThread({ threadId });
  const read = watch.pipe(Stream.runHead, Effect.map(Option.getOrThrow));
  // A new subscription starts with the whole conversation, and later updates carry only changes.
  const until = (done: (state: Conversation) => boolean) =>
    watch.pipe(Stream.filter(done), Stream.runHead, Effect.andThen(read));
  const idle = until((state) => !state.running && !state.queued.length);
  const texts = (state: Conversation, kind: string) =>
    state.messages.filter((message) => message.kind === kind).map((message) => message.text);
  const queued = (state: Conversation) => state.queued.map((message) => message.prompt);
  return {
    db,
    threadId,
    service,
    images,
    until,
    idle,
    prompts,
    steered,
    pictures,
    pointed,
    home,
    agent,
    run,
    texts,
    queued,
  };
});

it.effect("a message sent during a turn joins it, or waits when the agent cannot take it", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, steered, agent, texts, queued } = yield* setup;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "also this", followUp: "steer" });
    const joined = yield* until(() => true);
    assert.deepStrictEqual(steered, ["also this"]);
    assert.deepStrictEqual(texts(joined, "user"), ["work", "also this"]);
    assert.deepStrictEqual(joined.queued, []);

    agent.steerable?.(undefined);
    yield* service.sendMessage({ threadId, prompt: "later", followUp: "steer" });
    yield* service.sendMessage({ threadId, prompt: "after", mode: "full", followUp: "queue" });
    const waiting = yield* until(() => true);
    assert.deepStrictEqual(queued(waiting), ["later", "after"]);
    assert.deepStrictEqual(prompts, ["work"]);
    assert.isTrue(waiting.running);

    yield* Deferred.succeed(agent.finish, undefined);
    const done = yield* idle;
    assert.deepStrictEqual(prompts, ["work", "later", "after"]);
    assert.deepStrictEqual(texts(done, "user"), ["work", "also this", "later", "after"]);
    assert.deepStrictEqual(texts(done, "assistant"), ["Did work", "Did later", "Did after"]);
    assert.notInclude(texts(done, "notice"), unreadNotice);
  }).pipe(Effect.provide(database)),
);

it.effect("a turn that ends before the agent read a message says so and still completes", () =>
  Effect.gen(function* () {
    const { threadId, service, idle, agent, texts } = yield* setup;
    agent.reads = false;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "unread", followUp: "steer" });
    yield* service.sendMessage({ threadId, prompt: "next", followUp: "queue" });
    yield* Deferred.succeed(agent.finish, undefined);
    const done = yield* idle;
    assert.deepStrictEqual(texts(done, "notice"), [unreadNotice]);
    assert.deepStrictEqual(texts(done, "user"), ["work", "unread", "next"]);
  }).pipe(Effect.provide(database)),
);

it.effect("queued messages are edited, removed and sent early, and a stop holds the rest", () =>
  Effect.gen(function* () {
    const { threadId, service, images, until, idle, prompts, steered, agent, run, queued } =
      yield* setup;
    agent.takesMessages = false;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    for (const prompt of ["a", "b", "c"])
      yield* service.sendMessage({ threadId, prompt, followUp: "queue" });
    const [a, b, c] = (yield* until((state) => state.queued.length === 3)).queued;
    yield* service.editQueuedMessage({ threadId, id: b!.id, prompt: "B" });
    yield* service.removeQueuedMessage({ threadId, id: a!.id });
    assert.deepStrictEqual(queued(yield* until(() => true)), ["B", "c"]);
    const blank = yield* Effect.flip(
      service.editQueuedMessage({ threadId, id: b!.id, prompt: " " }),
    );
    assert.match(blank.reason, /Enter a message/);

    // An agent that cannot take the message now gets it first once the turn ends.
    yield* service.sendQueuedMessage({ threadId, id: c!.id });
    assert.deepStrictEqual(queued(yield* until(() => true)), ["c", "B"]);
    assert.deepStrictEqual(steered, []);

    yield* service.interrupt({ threadId });
    const stopped = yield* until((state) => !state.running);
    assert.deepStrictEqual(queued(stopped), ["c", "B"]);
    assert.deepStrictEqual(prompts, ["work"]);

    // A restarted server shows the queue again and sends nothing on its own.
    const restarted = yield* make({ ...services, images, run });
    const reopened = yield* restarted
      .watchThread({ threadId })
      .pipe(Stream.runHead, Effect.map(Option.getOrThrow));
    assert.deepStrictEqual(queued(reopened), ["c", "B"]);
    assert.deepStrictEqual(prompts, ["work"]);

    yield* service.sendQueuedMessage({ threadId, id: b!.id });
    yield* idle;
    assert.deepStrictEqual(prompts, ["work", "B", "c"]);
    const sent = yield* Effect.flip(
      service.editQueuedMessage({ threadId, id: c!.id, prompt: "late" }),
    );
    assert.match(sent.reason, /already sent/);
    assert.match(
      (yield* Effect.flip(service.sendQueuedMessage({ threadId, id: c!.id }))).reason,
      /already sent/,
    );
  }).pipe(Effect.provide(database)),
);

it.effect("a queued message steers into the running turn when sent early", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, steered, agent, texts } = yield* setup;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "wait", followUp: "queue" });
    const [wait] = (yield* until((state) => state.queued.length === 1)).queued;
    yield* service.sendQueuedMessage({ threadId, id: wait!.id });
    assert.deepStrictEqual(steered, ["wait"]);
    assert.deepStrictEqual((yield* until(() => true)).queued, []);
    yield* Deferred.succeed(agent.finish, undefined);
    assert.deepStrictEqual(texts(yield* idle, "user"), ["work", "wait"]);
    assert.deepStrictEqual(prompts, ["work"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a failed turn and a paused thread hold the queue, and a new message releases it", () =>
  Effect.gen(function* () {
    const { db, threadId, service, until, idle, prompts, queued } = yield* setup;
    yield* db.insert(queuedMessages).values({
      id: "held",
      threadId,
      prompt: "held",
      options: { mode: "acceptEdits" },
      createdAt: "1",
    });
    yield* service.sendMessage({ threadId, prompt: "fail" });
    const failed = yield* until((state) => !state.running);
    assert.deepStrictEqual(queued(failed), ["held"]);
    assert.deepStrictEqual(prompts, ["fail"]);

    yield* service.pauseThread({ threadId });
    const paused = yield* Effect.flip(service.sendQueuedMessage({ threadId, id: "held" }));
    assert.match(paused.reason, /paused/);
    yield* service.resumeThread({ threadId });
    assert.deepStrictEqual(prompts, ["fail"]);

    yield* service.sendMessage({ threadId, prompt: "again", followUp: "steer" });
    yield* idle;
    assert.deepStrictEqual(prompts, ["fail", "again", "held"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message the agent accepts late leaves the queue for the conversation", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, agent, texts, queued } = yield* setup;
    const answer = Promise.withResolvers<void>();
    agent.answer = answer.promise;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    const slow = yield* Effect.forkChild(
      service.sendMessage({ threadId, prompt: "slow", followUp: "steer" }),
    );
    yield* Deferred.await(agent.offered);
    // The thread stays free while the agent decides: a stop or a permission answer would pass too.
    yield* service.sendMessage({ threadId, prompt: "behind", followUp: "queue" });
    yield* TestClock.adjust(steerWait);
    yield* Fiber.join(slow);
    const waiting = yield* until(() => true);
    assert.deepStrictEqual(queued(waiting), ["behind", "slow"]);
    assert.deepStrictEqual(texts(waiting, "user"), ["work"]);

    answer.resolve();
    const joined = yield* until((state) => state.queued.length === 1);
    assert.deepStrictEqual(queued(joined), ["behind"]);
    assert.deepStrictEqual(texts(joined, "user"), ["work", "slow"]);
    yield* Deferred.succeed(agent.finish, undefined);
    assert.deepStrictEqual(texts(yield* idle, "user"), ["work", "slow", "behind"]);
    assert.deepStrictEqual(prompts, ["work", "behind"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message the agent refuses late stays queued and runs once", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, agent, texts, queued } = yield* setup;
    const answer = Promise.withResolvers<void>();
    agent.answer = answer.promise;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    const slow = yield* Effect.forkChild(
      service.sendMessage({ threadId, prompt: "slow", followUp: "steer" }),
    );
    yield* Deferred.await(agent.offered);
    yield* TestClock.adjust(steerWait);
    yield* Fiber.join(slow);
    const [row] = (yield* until((state) => state.queued.length === 1)).queued;
    // Sending it early does not offer it to the agent a second time.
    yield* service.sendQueuedMessage({ threadId, id: row!.id });
    answer.reject(new Error("refused"));
    assert.deepStrictEqual(queued(yield* until(() => true)), ["slow"]);
    yield* Deferred.succeed(agent.finish, undefined);
    assert.deepStrictEqual(texts(yield* idle, "user"), ["work", "slow"]);
    assert.deepStrictEqual(prompts, ["work", "slow"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a failed turn with an unread message is failed and holds the queue", () =>
  Effect.gen(function* () {
    const { threadId, service, until, prompts, agent, texts, queued } = yield* setup;
    agent.reads = false;
    agent.fails = true;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "unread", followUp: "steer" });
    yield* service.sendMessage({ threadId, prompt: "next", followUp: "queue" });
    yield* Deferred.succeed(agent.finish, undefined);
    const failed = yield* until((state) => !state.running);
    assert.deepStrictEqual(texts(failed, "error"), ["No reply"]);
    assert.deepStrictEqual(texts(failed, "notice"), [unreadNotice]);
    assert.strictEqual(outcome(failed.messages).status, "failed");
    assert.deepStrictEqual(queued(failed), ["next"]);
    assert.isTrue(failed.queueHeld);
    assert.deepStrictEqual(prompts, ["work"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message sent right after a stop goes out, behind the ones already queued", () =>
  Effect.gen(function* () {
    const { threadId, service, idle, prompts, agent, queued } = yield* setup;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "earlier", followUp: "queue" });
    yield* service.interrupt({ threadId });
    yield* service.sendMessage({ threadId, prompt: "after stop", followUp: "steer" });
    assert.deepStrictEqual(queued(yield* idle), []);
    assert.deepStrictEqual(prompts, ["work", "earlier", "after stop"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message that asks for other options than the running turn waits for it", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, steered, agent, queued } = yield* setup;
    const full = { mode: "full", model: "one" } as const;
    yield* service.sendMessage({ threadId, prompt: "work", ...full });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "same", ...full, followUp: "steer" });
    yield* service.sendMessage({
      threadId,
      prompt: "ask",
      ...full,
      mode: "ask",
      followUp: "steer",
    });
    yield* service.sendMessage({
      threadId,
      prompt: "two",
      ...full,
      model: "two",
      followUp: "steer",
    });
    const waiting = yield* until(() => true);
    assert.deepStrictEqual(steered, ["same"]);
    assert.deepStrictEqual(queued(waiting), ["ask", "two"]);
    // Sending one early keeps it out of the turn too, and moves it to the front.
    yield* service.sendQueuedMessage({ threadId, id: waiting.queued[1]!.id });
    assert.deepStrictEqual(steered, ["same"]);
    yield* Deferred.succeed(agent.finish, undefined);
    yield* idle;
    assert.deepStrictEqual(prompts, ["work", "two", "ask"]);
  }).pipe(Effect.provide(database)),
);

it.effect(
  "a message with only an image joins the turn or waits, and one with nothing is refused",
  () =>
    Effect.gen(function* () {
      const { threadId, service, until, idle, prompts, pictures, agent } = yield* setup;
      yield* service.sendMessage({ threadId, prompt: "work" });
      yield* Deferred.await(agent.started);
      const image = { threadId, prompt: "", images: [picture] };
      yield* service.sendMessage({ ...image, followUp: "steer" });
      yield* service.sendMessage({ ...image, followUp: "queue" });
      const blank = yield* Effect.flip(
        service.sendMessage({ threadId, prompt: " ", images: [], files: [], followUp: "queue" }),
      );
      assert.strictEqual(blank.reason, "Enter a message.");
      assert.lengthOf((yield* until(() => true)).queued, 1);
      yield* Deferred.succeed(agent.finish, undefined);
      const sent = (yield* idle).messages.filter(({ kind }) => kind === "user");
      assert.deepStrictEqual(
        sent.map(({ text, images }) => [text, images?.map(({ name }) => name)]),
        [
          ["work", undefined],
          ["", ["bug.png"]],
          ["", ["bug.png"]],
        ],
      );
      assert.deepStrictEqual(prompts, ["work", ""]);
      assert.deepStrictEqual(pictures, [[], ["bug.png"], ["bug.png"]]);
    }).pipe(Effect.provide(database)),
);

it.effect("a message with images joins the turn or waits, and keeps its images either way", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, steered, pictures, agent, texts } = yield* setup;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "look", images: [picture], followUp: "steer" });
    const joined = yield* until(() => true);
    assert.deepStrictEqual(steered, ["look"]);
    assert.deepStrictEqual(joined.queued, []);
    const shown = joined.messages.find((message) => message.text === "look");
    assert.deepStrictEqual(
      shown?.images?.map((image) => image.name),
      ["bug.png"],
    );

    // The agent no longer takes images into its turn: the message waits with them.
    agent.takesImages = false;
    yield* service.sendMessage({ threadId, prompt: "later", images: [picture], followUp: "steer" });
    yield* service.sendMessage({ threadId, prompt: "after", images: [picture], followUp: "queue" });
    const waiting = yield* until(() => true);
    assert.deepStrictEqual(
      waiting.queued.map(({ prompt, images }) => [prompt, images?.map((image) => image.name)]),
      [
        ["later", ["bug.png"]],
        ["after", ["bug.png"]],
      ],
    );
    assert.deepStrictEqual(steered, ["look"]);
    assert.deepStrictEqual(texts(waiting, "user"), ["work", "look"]);

    // A queued message sent early is not offered to the agent without its images either.
    yield* service.sendQueuedMessage({ threadId, id: waiting.queued[1]!.id });
    assert.deepStrictEqual(steered, ["look"]);
    yield* Deferred.succeed(agent.finish, undefined);
    const done = yield* idle;
    assert.deepStrictEqual(
      done.messages
        .filter((message) => message.kind === "user")
        .map(({ text, images }) => [text, images?.length]),
      [
        ["work", undefined],
        ["look", 1],
        ["after", 1],
        ["later", 1],
      ],
    );
    assert.deepStrictEqual(pictures, [[], ["bug.png"], ["bug.png"], ["bug.png"]]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message with files joins the turn or waits, and keeps them either way", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, steered, pointed, home, agent } = yield* setup;
    const folder = join(home, "sources");
    const file = join(folder, "notes.txt");
    yield* Effect.promise(() => mkdir(folder).then(() => writeFile(file, "Make the door open.")));
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({
      threadId,
      prompt: "look",
      files: [
        { kind: "file", path: file },
        { kind: "folder", path: folder },
        { kind: "file", path: file },
      ],
      followUp: "steer",
    });
    const joined = yield* until(() => true);
    assert.deepStrictEqual(steered, ["look"]);
    // The same file twice is pointed to once.
    assert.deepStrictEqual(joined.messages.find((message) => message.text === "look")?.files, [
      { kind: "file", path: file },
      { kind: "folder", path: folder },
    ]);

    yield* service.sendMessage({
      threadId,
      prompt: "after",
      files: [{ kind: "folder", path: folder }],
      followUp: "queue",
    });
    const waiting = yield* until(() => true);
    assert.deepStrictEqual(
      waiting.queued.map(({ prompt, files }) => [prompt, files?.map((one) => one.path)]),
      [["after", [folder]]],
    );
    // A path that is gone, or a folder sent as a file, never reaches the agent.
    for (const missing of [
      { kind: "file", path: join(folder, "gone.txt") },
      { kind: "file", path: folder },
      { kind: "folder", path: "sources" },
    ] as const) {
      const refused = yield* Effect.flip(
        service.sendMessage({ threadId, prompt: "bad", files: [missing], followUp: "queue" }),
      );
      assert.match(refused.reason, /is no longer available\.$/);
    }

    yield* Deferred.succeed(agent.finish, undefined);
    const done = yield* idle;
    assert.deepStrictEqual(
      done.messages
        .filter((message) => message.kind === "user")
        .map(({ text, files }) => [text, files?.length]),
      [
        ["work", undefined],
        ["look", 2],
        ["after", 1],
      ],
    );
    assert.deepStrictEqual(pointed, [[], [file, folder], [folder]]);
  }).pipe(Effect.provide(database)),
);

it.effect("a removed or held message with images is never shown as sent", () =>
  Effect.gen(function* () {
    const { threadId, service, until, prompts, pictures, agent, run, images } = yield* setup;
    agent.takesMessages = false;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    for (const prompt of ["gone", "kept"])
      yield* service.sendMessage({ threadId, prompt, images: [picture], followUp: "queue" });
    const [gone, kept] = (yield* until((state) => state.queued.length === 2)).queued;
    yield* service.removeQueuedMessage({ threadId, id: gone!.id });
    assert.match(
      (yield* Effect.flip(service.removeQueuedMessage({ threadId, id: gone!.id }))).reason,
      /already sent/,
    );
    yield* service.interrupt({ threadId });
    const stopped = yield* until((state) => !state.running);
    assert.deepStrictEqual(
      stopped.queued.map(({ prompt, images: sent }) => [prompt, sent?.length]),
      [["kept", 1]],
    );
    assert.isTrue(stopped.queueHeld);
    assert.isFalse(stopped.messages.some((message) => message.images?.length));
    assert.deepStrictEqual(prompts, ["work"]);

    // The image is still there for the composer to take back, and after a restart.
    const url = yield* service.turnImage({ threadId, imageId: kept!.images![0]!.id });
    assert.strictEqual(url, "data:image/png;base64," + png);
    const restarted = yield* make({ ...services, images, run });
    yield* restarted.sendQueuedMessage({ threadId, id: kept!.id });
    const sent = yield* restarted.watchThread({ threadId }).pipe(
      Stream.filter((state) => !state.running && !state.queued.length),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
    );
    assert.deepStrictEqual(sent.queued, []);
    assert.deepStrictEqual(pictures, [[], ["bug.png"]]);
  }).pipe(Effect.provide(database)),
);

it.effect("an invalid image prevents a message from reaching the agent or the queue", () =>
  Effect.gen(function* () {
    const { threadId, service, until, steered, agent } = yield* setup;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    const refused = yield* Effect.flip(
      service.sendMessage({ threadId, prompt: "wrong", images: [notes], followUp: "steer" }),
    );
    assert.match(refused.reason, /PNG, JPEG, GIF or WebP/);
    assert.deepStrictEqual(steered, []);
    assert.deepStrictEqual((yield* until(() => true)).queued, []);
  }).pipe(Effect.provide(database)),
);

it.effect("a stop holds a message the agent has not answered yet", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, agent, queued } = yield* setup;
    const answer = Promise.withResolvers<void>();
    agent.answer = answer.promise;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "earlier", followUp: "queue" });
    const slow = yield* Effect.forkChild(
      service.sendMessage({ threadId, prompt: "slow", followUp: "steer" }),
    );
    yield* Deferred.await(agent.offered);
    yield* service.interrupt({ threadId });
    answer.reject(new Error("refused"));
    yield* Fiber.join(slow);
    const stopped = yield* until((state) => !state.running);
    assert.deepStrictEqual(queued(stopped), ["earlier", "slow"]);
    assert.isTrue(stopped.queueHeld);
    assert.deepStrictEqual(prompts, ["work"]);

    yield* service.sendMessage({ threadId, prompt: "go" });
    yield* idle;
    assert.deepStrictEqual(prompts, ["work", "go", "earlier", "slow"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a stop holds a queued message sent early that the agent has not answered yet", () =>
  Effect.gen(function* () {
    const { threadId, service, until, prompts, agent, queued } = yield* setup;
    const answer = Promise.withResolvers<void>();
    agent.answer = answer.promise;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "wait", followUp: "queue" });
    const [wait] = (yield* until((state) => state.queued.length === 1)).queued;
    const early = yield* Effect.forkChild(service.sendQueuedMessage({ threadId, id: wait!.id }));
    yield* Deferred.await(agent.offered);
    yield* service.interrupt({ threadId });
    answer.reject(new Error("refused"));
    yield* Fiber.join(early);
    const stopped = yield* until((state) => !state.running);
    assert.deepStrictEqual(queued(stopped), ["wait"]);
    assert.isTrue(stopped.queueHeld);
    assert.deepStrictEqual(prompts, ["work"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a queued message sent early twice is offered to the agent once", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, steered, agent, texts } = yield* setup;
    const answer = Promise.withResolvers<void>();
    agent.answer = answer.promise;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "wait", followUp: "queue" });
    const [wait] = (yield* until((state) => state.queued.length === 1)).queued;
    const first = yield* Effect.forkChild(service.sendQueuedMessage({ threadId, id: wait!.id }));
    yield* Deferred.await(agent.offered);
    // The second send comes while the agent still decides on the first.
    let returned = false;
    const second = yield* Effect.forkChild(
      service
        .sendQueuedMessage({ threadId, id: wait!.id })
        .pipe(Effect.ensuring(Effect.sync(() => (returned = true)))),
    );
    yield* Effect.promise(() =>
      vi.waitFor(() => assert.isTrue(returned || steered.length > 1, "The second send is pending")),
    );
    assert.deepStrictEqual(steered, ["wait"]);
    yield* TestClock.adjust(steerWait);
    yield* Fiber.join(first);
    yield* Fiber.join(second);

    answer.resolve();
    yield* until((state) => !state.queued.length);
    yield* Deferred.succeed(agent.finish, undefined);
    assert.deepStrictEqual(texts(yield* idle, "user"), ["work", "wait"]);
    assert.deepStrictEqual(steered, ["wait"]);
    assert.deepStrictEqual(prompts, ["work"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a refused message leaves a held queue held, and the next one releases it", () =>
  Effect.gen(function* () {
    const { db, threadId, service, until, idle, prompts, queued } = yield* setup;
    yield* db.insert(queuedMessages).values({
      id: "held",
      threadId,
      prompt: "held",
      options: { mode: "acceptEdits" },
      createdAt: "1",
    });
    const refused = yield* Effect.flip(
      service.sendMessage({ threadId, prompt: "wrong", images: [notes], followUp: "steer" }),
    );
    assert.match(refused.reason, /PNG, JPEG, GIF or WebP/);
    const held = yield* until(() => true);
    assert.deepStrictEqual(queued(held), ["held"]);
    assert.isTrue(held.queueHeld);
    assert.deepStrictEqual(prompts, []);

    yield* service.sendMessage({ threadId, prompt: "go", followUp: "steer" });
    yield* idle;
    assert.deepStrictEqual(prompts, ["go", "held"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message refused during a turn leaves the queue flowing", () =>
  Effect.gen(function* () {
    const { threadId, service, until, idle, prompts, agent, queued } = yield* setup;
    agent.takesMessages = false;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    yield* service.sendMessage({ threadId, prompt: "next", followUp: "queue" });
    const refused = yield* Effect.flip(service.sendMessage({ threadId, prompt: "barge" }));
    assert.match(refused.reason, /Wait for this turn/);
    const waiting = yield* until(() => true);
    assert.deepStrictEqual(queued(waiting), ["next"]);
    assert.isFalse(waiting.queueHeld);
    yield* Deferred.succeed(agent.finish, undefined);
    yield* idle;
    assert.deepStrictEqual(prompts, ["work", "next"]);
  }).pipe(Effect.provide(database)),
);

it.effect("a message the agent accepts as its turn ends is not sent again", () =>
  Effect.gen(function* () {
    const { threadId, service, images, until, idle, prompts, agent, texts } = yield* setup;
    const answer = Promise.withResolvers<void>();
    agent.answer = answer.promise;
    yield* service.sendMessage({ threadId, prompt: "work" });
    yield* Deferred.await(agent.started);
    const slow = yield* Effect.forkChild(
      service.sendMessage({ threadId, prompt: "slow", followUp: "steer" }),
    );
    yield* Deferred.await(agent.offered);
    // Another send keeps the thread's gate while the agent accepts the message and the turn ends,
    // so the message is placed only after both.
    const saving = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const save = images.save;
    Object.assign(images, {
      save: (...input: Parameters<typeof save>) =>
        Deferred.succeed(saving, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.andThen(save(...input)),
        ),
    });
    const blocking = yield* Effect.forkChild(
      Effect.exit(
        service.sendMessage({ threadId, prompt: "wrong", images: [notes], followUp: "queue" }),
      ),
    );
    yield* Deferred.await(saving);
    yield* TestClock.adjust(steerWait);
    answer.resolve();
    yield* until((state) => texts(state, "user").includes("slow"));
    yield* Deferred.succeed(agent.finish, undefined);
    yield* until((state) => !state.running);
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(blocking);
    yield* Fiber.join(slow);
    const done = yield* idle;
    assert.deepStrictEqual(texts(done, "user"), ["work", "slow"]);
    assert.deepStrictEqual(prompts, ["work"]);
  }).pipe(Effect.provide(database)),
);
