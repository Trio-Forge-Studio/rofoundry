import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import * as Stream from "effect/Stream";

import * as Option from "effect/Option";
import type { Connection, Endpoint } from "./ipc.ts";
import {
  type Conversation,
  type NewProject,
  type SetupStep,
  ProjectError,
  Hub,
  rpcUrl,
  SpeechRpcs,
} from "./index.ts";

const protocol = (connection: Endpoint) =>
  RpcClient.layerProtocolSocket().pipe(
    Layer.provide(RpcSerialization.layerJson),
    Layer.provide(Socket.layerWebSocket(rpcUrl(connection), { protocols: connection.token })),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
  );

const speechClient = (endpoint: Endpoint) =>
  Layer.build(protocol(endpoint)).pipe(
    Effect.flatMap((services) => RpcClient.make(SpeechRpcs).pipe(Effect.provide(services))),
  );

export const connect = Effect.fn("Hub.connect")(function* (connection: Connection) {
  const services = yield* Layer.build(protocol(connection));
  const client = yield* RpcClient.make(Hub).pipe(Effect.provide(services));
  // Under WSL2 the hub server runs in Linux, and a server on Windows transcribes.
  const speech = connection.speech ? yield* speechClient(connection.speech) : client;
  const watchThread = (...[input, options]: Parameters<typeof client.watchThread<false>>) =>
    client.watchThread({ ...input, initialHistoryOnly: true }, options).pipe(
      Stream.mapAccum(
        (): Pick<Conversation, "messages" | "before" | "earlierUsage"> => ({
          messages: [],
          before: null,
        }),
        (snapshot, { append, messages, ...state }) => {
          const previous = snapshot.messages;
          const last = previous.at(-1);
          const updated =
            append && last
              ? previous.with(previous.length - 1, { ...last, text: last.text + append })
              : previous;
          const next = !updated.length
            ? messages
            : messages.length
              ? updated.concat(messages)
              : updated;
          const conversation: Conversation = { ...snapshot, ...state, messages: next };
          return [conversation, [conversation]];
        },
      ),
    );
  return {
    ...client,
    createProject: (input: NewProject, report?: (step: SetupStep) => void) =>
      client.createProject(input).pipe(
        Stream.tap((value) =>
          Effect.sync(() => {
            if (typeof value === "string") report?.(value);
          }),
        ),
        Stream.runLast,
        Effect.flatMap((last) =>
          Option.isSome(last) && typeof last.value !== "string"
            ? Effect.succeed(last.value)
            : Effect.fail(
                new ProjectError({
                  reason: "Project setup stopped before the game was registered.",
                }),
              ),
        ),
      ),
    watchThread,
    watchSpeech: speech.watchSpeech,
    downloadSpeechModel: speech.downloadSpeechModel,
    cancelSpeechModelDownload: speech.cancelSpeechModelDownload,
    deleteSpeechModel: speech.deleteSpeechModel,
    speechDevices: speech.speechDevices,
    warmDictation: speech.warmDictation,
    dictate: speech.dictate,
    dictationAudio: speech.dictationAudio,
    finishDictation: speech.finishDictation,
  };
});
