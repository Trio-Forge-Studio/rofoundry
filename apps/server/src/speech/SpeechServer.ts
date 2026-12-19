import * as Crypto from "node:crypto";
import { rm } from "node:fs/promises";
import * as Http from "node:http";
import * as Path from "node:path";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { type Endpoint, RPC_PATH, SpeechRpcs } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { SpeechEngine } from "./Engine.ts";
import { ModelStore } from "./ModelStore.ts";
import { Speech } from "./Speech.ts";

/** The speech calls, for the hub server and for the Windows speech server. */
export const speechHandlers = (speech: Speech["Service"]) =>
  SpeechRpcs.of({
    watchSpeech: () => speech.status,
    downloadSpeechModel: () => speech.download,
    cancelSpeechModelDownload: () => speech.cancel,
    deleteSpeechModel: () => speech.remove,
    speechDevices: () => speech.devices,
    warmDictation: ({ compute }) => speech.warm(compute),
    dictate: ({ id, words, compute }) => speech.dictate(id, words, compute),
    dictationAudio: ({ id, pcm }) => speech.audio(id, pcm),
    finishDictation: ({ id }) => speech.finish(id),
  });

/** Under WSL2 the model lives on Windows, so a Linux profile frees the copy an older build downloaded. */
export const removeLinuxModels = (dataDirectory: string) =>
  Effect.promise(() =>
    rm(Path.join(dataDirectory, "speech", "models"), { recursive: true, force: true }).catch(
      () => undefined,
    ),
  );

/**
 * Serves dictation on Windows while the hub server runs in WSL2, so the model
 * can use the Windows GPU. The model is stored in the Windows data folder.
 */
export const layer = (dataDirectory: string, workerPath: string) =>
  SpeechRpcs.toLayer(Effect.map(Speech, speechHandlers)).pipe(
    Layer.provide(Speech.layer),
    Layer.provide(ModelStore.layer(dataDirectory)),
    Layer.provide(SpeechEngine.layer({ workerPath })),
    Layer.provide(NodeFileSystem.layer),
    Layer.merge(RpcSerialization.layerJson),
    Layer.merge(
      NodeHttpServer.layerServer(() => Http.createServer(), {
        host: "127.0.0.1",
        port: 0,
        gracefulShutdownTimeout: "1 second",
      }),
    ),
  );

export const listen = Effect.gen(function* () {
  const rpc = yield* RpcServer.toHttpEffectWebsocket(SpeechRpcs);
  const server = yield* HttpServer.HttpServer;
  if (!("port" in server.address)) return yield* Effect.die("Expected IPv4 loopback");
  const endpoint: Endpoint = {
    port: server.address.port,
    token: Crypto.randomBytes(32).toString("hex"),
  };
  yield* server.serve(
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (
        request.url !== RPC_PATH ||
        request.method !== "GET" ||
        request.headers.upgrade?.toLowerCase() !== "websocket"
      )
        return HttpServerResponse.empty({ status: 404 });
      if (request.headers["sec-websocket-protocol"] !== endpoint.token)
        return HttpServerResponse.empty({ status: 401 });
      return yield* Effect.interruptible(rpc);
    }),
  );
  return endpoint;
});
