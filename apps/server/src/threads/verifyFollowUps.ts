import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Conversation, ProjectError, Provider } from "@rofoundry/contracts";
import { connect } from "@rofoundry/contracts/client";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { encodeRgbaPng } from "../Png.ts";
import * as Server from "../Server.ts";
import { prepare } from "../toolchain/Toolchain.ts";
import { unreadNotice } from "./Delegation.ts";

// Sends one message into a running turn and queues another, with the real agents. Each carries a
// picture the agent must describe. Then sends one
// while the agent waits for a permission, and answers the permission six seconds later.
// Pass provider names to check only those: `verifyFollowUps.ts claude`. Pass `--home=<folder>` to
// keep the game and its threads in a data folder the built app can open afterwards.
const isProvider = Schema.is(Provider);
const chosen = process.argv.slice(2).filter(isProvider);
const providers = chosen.length ? chosen : Provider.literals;
const kept = process.argv.find((argument) => argument.startsWith("--home="))?.slice(7);
if (kept) await mkdir(kept, { recursive: true });
const home = kept ? resolve(kept) : await mkdtemp(join(tmpdir(), "rofoundry-follow-ups-"));
const work =
  "Do not edit files. Wait four seconds with one shell command (`sleep 4`, or `Start-Sleep -Seconds 4` in PowerShell). Do that three times, each in its own tool call. Then reply with the single word DONE.";
const squares =
  "the four color names of the squares in the attached image, in reading order: top-left, top-right, bottom-left, bottom-right";
const steer = `Change of plan: after DONE, add the word BANANA on its own line, then ${squares}.`;
const queued = `Reply with the single word KIWI, then ${squares}. Run no tools.`;
const supervised =
  "Run the shell command `node --version` in one tool call. Then reply with the single word DONE.";
const during = "Change of plan: after DONE, add the word MANGO on its own line.";

const palette = {
  red: [220, 30, 30],
  green: [30, 160, 60],
  blue: [30, 80, 220],
  yellow: [245, 215, 20],
  black: [0, 0, 0],
  white: [255, 255, 255],
} as const;
type Color = keyof typeof palette;
const names = Object.keys(palette).filter((name): name is Color => name in palette);

/** Four squares in random colors, so an agent cannot name them without seeing the picture. */
async function picture() {
  const colors = names.toSorted(() => Math.random() - 0.5).slice(0, 4);
  const size = 256;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const quadrant = (y < size / 2 ? 0 : 2) + (x < size / 2 ? 0 : 1);
      pixels.set([...palette[colors[quadrant]!], 255], (y * size + x) * 4);
    }
  const data = (await encodeRgbaPng(size, size, pixels)).toString("base64");
  return { colors, images: [{ name: "squares.png", data }] };
}
/** The color names a reply gives after `word`. */
const colorsAfter = (reply: string, word: string) =>
  reply
    .slice(reply.indexOf(word))
    .toLowerCase()
    .match(new RegExp(names.join("|"), "g")) ?? [];

const run = Effect.gen(function* () {
  const layer = Server.layer(
    home,
    resolve("apps/server/drizzle"),
    {
      template: resolve("packages/game-template/template"),
      prepare: (folder) =>
        prepare(home, folder).pipe(Effect.mapError((e) => new ProjectError({ reason: e.message }))),
    },
    resolve("apps/server/src/speech/engineWorker.ts"),
  );
  const connection = yield* Server.listen.pipe(Effect.provide(yield* Layer.build(layer)));
  const client = yield* connect(connection);
  const enabled = { enabled: true, custom: [], hidden: [] };
  yield* client.setAgentModels({ providers: { codex: enabled, claude: enabled } });
  const { id: projectId } = yield* client.createProject({ name: "Follow-ups", parentFolder: home });
  for (const provider of providers) {
    const info = yield* client.providerInfo({ provider, limits: false });
    assert.equal(info.status, "connected", provider);
    const model = info.models[0]?.id;
    assert(model, "No available model for " + provider);
    const thread = yield* client.startThread({
      projectId,
      provider,
      model,
      mode: "full",
      prompt: work,
    });
    const threadId = thread.id;
    const steered = yield* Effect.promise(picture);
    const waiting = yield* Effect.promise(picture);
    let messages: Conversation["messages"] = [];
    let sent = false;
    let waited = false;
    yield* client.watchThread({ threadId }).pipe(
      Stream.tap((update) =>
        Effect.gen(function* () {
          messages = update.messages;
          waited ||=
            update.running &&
            update.queued.some((entry) => entry.prompt === queued && entry.images?.length === 1);
          if (sent || !messages.some((message) => message.kind === "tool")) return;
          sent = true;
          const options = { threadId, model, mode: "full" } as const;
          yield* client.sendMessage({
            ...options,
            prompt: steer,
            images: steered.images,
            followUp: "steer",
          });
          yield* client.sendMessage({
            ...options,
            prompt: queued,
            images: waiting.images,
            followUp: "queue",
          });
        }),
      ),
      Stream.filter(
        (update) =>
          !update.running &&
          !update.queued.length &&
          update.messages.filter((message) => message.kind === "user").length === 3,
      ),
      Stream.runHead,
      Effect.timeout("5 minutes"),
    );
    for (const { kind, text } of messages)
      console.log(provider, kind.padEnd(9), JSON.stringify(text.slice(0, 100)));
    const texts = (kind: string) => messages.filter((m) => m.kind === kind).map((m) => m.text);
    assert.deepEqual(texts("error"), []);
    assert(!texts("notice").includes(unreadNotice), "The agent never read the steering message.");
    assert.deepEqual(texts("user"), [work, steer, queued]);
    assert(waited, "The queued message never waited for the running turn with its image.");
    assert.deepEqual(
      messages
        .filter((message) => message.kind === "user")
        .map((message) => message.images?.length),
      [undefined, 1, 1],
    );
    const next = messages.findLastIndex((message) => message.kind === "user");
    const replies = (turn: Conversation["messages"]) =>
      turn
        .filter((message) => message.kind === "assistant")
        .map((message) => message.text)
        .join("\n");
    const first = replies(messages.slice(0, next));
    const second = replies(messages.slice(next));
    const kinds = messages.map((message) => message.kind);
    assert(
      kinds.indexOf("user", 1) < kinds.indexOf("usage"),
      "The steering message ran as a turn of its own.",
    );
    assert.match(first, /DONE/);
    assert.match(first, /BANANA/, "The running turn did not take the steering message.");
    assert.doesNotMatch(first, /KIWI/);
    assert.match(second, /KIWI/, "The queued message did not run after the turn.");
    assert.deepEqual(colorsAfter(first, "BANANA"), steered.colors, "Steered image: " + first);
    assert.deepEqual(colorsAfter(second, "KIWI"), waiting.colors, "Queued image: " + second);
    console.log(
      provider,
      model,
      "took a message during its turn and ran the queued one after it. It named the picture of each:",
      steered.colors.join(", "),
      "and",
      waiting.colors.join(", ") + ".",
    );

    const asking = yield* client.startThread({
      projectId,
      provider,
      model,
      mode: "ask",
      prompt: supervised,
    });
    let state: Conversation | undefined;
    let asked = false;
    let shown: "before" | "after" | undefined;
    // The first permission waits six seconds for its answer, longer than a send waits for the agent.
    const answer = (requestId: string) =>
      Effect.gen(function* () {
        if (!asked) {
          asked = true;
          yield* client.sendMessage({
            threadId: asking.id,
            prompt: during,
            model,
            mode: "ask",
            followUp: "steer",
          });
          yield* Effect.sleep("6 seconds");
          const joined = state?.messages.some((message) => message.text === during);
          shown = joined ? "before" : "after";
          assert(joined || state?.queued.some((entry) => entry.prompt === during), "Message lost.");
        }
        yield* client.respond({ threadId: asking.id, requestId, allow: true });
      });
    let answering: string | undefined;
    yield* client.watchThread({ threadId: asking.id }).pipe(
      Stream.tap((update) =>
        Effect.gen(function* () {
          state = update;
          const requestId = update.permission?.id;
          if (!requestId || requestId === answering) return;
          answering = requestId;
          yield* Effect.forkScoped(answer(requestId));
        }),
      ),
      Stream.filter((update) => asked && !!shown && !update.running && !update.queued.length),
      Stream.runHead,
      Effect.timeout("5 minutes"),
    );
    const turn = state?.messages ?? [];
    for (const { kind, text } of turn)
      console.log(provider, kind.padEnd(9), JSON.stringify(text.slice(0, 100)));
    const said = (kind: string) => turn.filter((m) => m.kind === kind).map((m) => m.text);
    assert.deepEqual(said("error"), []);
    assert.deepEqual(said("user"), [supervised, during], "The message was not delivered once.");
    assert(!said("notice").includes(unreadNotice), "The agent never read the message.");
    assert.match(said("assistant").join("\n"), /MANGO/);
    const order = turn.map((message) => message.kind);
    console.log(
      provider,
      model,
      "took a message sent during a permission once. It showed in the conversation",
      shown,
      "the permission was answered, and",
      order.indexOf("user", 1) < order.indexOf("usage")
        ? "joined the turn."
        : "ran as the next turn.",
    );
  }
});

await Effect.runPromise(run.pipe(Effect.scoped, Effect.timeout("15 minutes")));
console.log("Profile kept at", home);
