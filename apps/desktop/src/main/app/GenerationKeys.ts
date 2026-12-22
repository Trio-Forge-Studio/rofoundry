import type { ChildProcess } from "node:child_process";
import { join } from "node:path";
import {
  type ApiKeySettings,
  type ApiKeyStatus,
  GenerationKeyRequest,
  type GenerationKeyReply,
  generationProviders,
  type GenerationProvider,
  ProjectDeleted,
  type KeySource,
  type ProjectId,
} from "@rofoundry/contracts/ipc";
import { log } from "@rofoundry/contracts/diagnostics";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { removeProjectKeys } from "../publishing/Keys.ts";
import { keySlot, type KeyError } from "./EncryptedKeys.ts";

function slot(home: string, provider: GenerationProvider, projectId: ProjectId | null) {
  return keySlot(join(home, "generation-keys"), JSON.stringify([provider, projectId]));
}

export const settings = Effect.fnUntraced(
  function* (home: string, { projectId, change }: ApiKeySettings) {
    if (change) {
      const key = slot(home, change.provider, projectId);
      yield* change.apiKey === null ? key.remove : key.write(change.apiKey);
    }
    const source = Effect.fnUntraced(function* (
      provider: GenerationProvider,
    ): Effect.fn.Return<KeySource, KeyError> {
      if (projectId && (yield* slot(home, provider, projectId).exists)) return "override";
      return (yield* slot(home, provider, null).exists) ? "default" : "missing";
    });
    const sources = yield* Effect.all({
      openai: source("openai"),
      google: source("google"),
      elevenlabs: source("elevenlabs"),
    });
    return { ok: true, sources } satisfies ApiKeyStatus;
  },
  Effect.orElseSucceed(() => ({ ok: false }) as const),
);

export const resolveKey = Effect.fnUntraced(function* (
  home: string,
  projectId: ProjectId,
  provider: GenerationProvider,
) {
  const override = yield* slot(home, provider, projectId).read;
  return override ?? (yield* slot(home, provider, null).read);
});

/** Deletes every key and the Roblox creator saved for a project. The defaults stay. */
export const forgetProject = (home: string, projectId: ProjectId) =>
  Effect.all(
    [
      ...generationProviders.map((provider) => slot(home, provider, projectId).remove),
      removeProjectKeys({ dataDirectory: home, projectId }),
    ],
    { discard: true },
  );

const isDeletion = Schema.is(ProjectDeleted);
const isRequest = Schema.is(GenerationKeyRequest);
export function serveKeys(child: ChildProcess, home: string) {
  const receive = (message: unknown) => {
    if (isDeletion(message)) {
      Effect.runFork(
        forgetProject(home, message.projectId).pipe(Effect.catch(() => log("keys.removeFailed"))),
      );
      return;
    }
    if (!isRequest(message) || !child.connected) return;
    const { nonce, projectId, provider } = message;
    Effect.runFork(
      resolveKey(home, projectId, provider).pipe(
        Effect.match({
          onSuccess: (apiKey) => ({ ok: true, apiKey }) as const,
          onFailure: () => ({ ok: false }) as const,
        }),
        Effect.map((result) => {
          if (child.connected)
            child.send(
              {
                type: "generation-key-result",
                nonce,
                result,
              } satisfies typeof GenerationKeyReply.Type,
              () => {},
            );
        }),
      ),
    );
  };
  return Effect.acquireRelease(
    Effect.sync(() => child.on("message", receive)),
    () => Effect.sync(() => child.off("message", receive)),
  );
}
