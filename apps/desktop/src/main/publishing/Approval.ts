import type {
  AssetCreator,
  AssetUploadInput,
  AssetUploadResult,
  PublishInput,
  PublishResult,
} from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import { app, type Event, type MessageBoxOptions } from "electron";
import { readKey, writeCreator, writeKey } from "./Keys.ts";

export function confirmation(input: PublishInput): MessageBoxOptions {
  const live = input.target === "live";
  return {
    type: "warning",
    buttons: ["Cancel", "Accept"],
    defaultId: 0,
    cancelId: 0,
    title: live ? "Live publication" : "Staging publication",
    message: live
      ? "Publish the staged build to your live place?"
      : "Publish this commit to your staging place?",
    detail: [
      "Universe " + input.universeId,
      "Place " + input.placeId,
      "Commit " + input.commit,
      ...(input.assets
        ? [
            `New models and animations go to ${input.assets.creator.type} ${input.assets.creator.id}`,
          ]
        : []),
      live
        ? "Accept uploads the staged build immediately. Players can receive this version."
        : "Check that this is a staging place. Accept uploads this version immediately.",
    ].join("\n"),
  };
}

type Window = {
  on(event: "close", listener: (event: Event) => void): unknown;
  off(event: "close", listener: (event: Event) => void): unknown;
};

/** Keeps the window and the app open until the upload ends. */
export const holdOpen = Effect.fnUntraced(function* <Result>(
  owner: Window,
  upload: Effect.Effect<Result>,
) {
  const waitForUpload = (event: Event) => event.preventDefault();
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      owner.on("close", waitForUpload);
      app.on("before-quit", waitForUpload);
    }),
    () =>
      Effect.sync(() => {
        owner.off("close", waitForUpload);
        app.off("before-quit", waitForUpload);
      }),
  );
  return yield* upload;
}, Effect.scoped);

export const confirmUpload = Effect.fnUntraced(function* <Result>(
  owner: Window,
  choose: () => Promise<{ response: number }>,
  cancelled: string,
  upload: Effect.Effect<Result>,
) {
  const choice = yield* Effect.promise(choose);
  if (choice.response !== 1) return { ok: false as const, message: cancelled };
  return yield* holdOpen(owner, upload);
});

export const uploadWithProjectKey = Effect.fnUntraced(
  function* <Input extends { projectId: string; apiKey: string }, Result extends { ok: boolean }>(
    dataDirectory: string,
    input: Input,
    upload: (input: Input) => Effect.Effect<Result>,
    storageWarning: Effect.Effect<void>,
  ) {
    const project = { dataDirectory, projectId: input.projectId };
    const apiKey = input.apiKey || (yield* readKey(project));
    const result = yield* upload({ ...input, apiKey });
    if (result.ok && input.apiKey) {
      yield* writeKey({ ...project, apiKey }).pipe(Effect.catch(() => storageWarning));
    }
    return result;
  },
  Effect.catch((error) => Effect.succeed({ ok: false as const, message: error.message })),
);

/** Runs an accepted upload, then remembers the creator of its assets for the project's next Accept. */
const rememberingCreator = Effect.fnUntraced(function* <
  Input extends { projectId: string; apiKey: string },
  Result extends { ok: boolean },
>(
  dataDirectory: string,
  input: Input,
  creator: AssetCreator | undefined,
  upload: (input: Input) => Effect.Effect<Result>,
  storageWarning: Effect.Effect<void>,
) {
  const result = yield* uploadWithProjectKey(dataDirectory, input, upload, storageWarning);
  if (result.ok && creator)
    yield* writeCreator(creator, { dataDirectory, projectId: input.projectId }).pipe(Effect.ignore);
  return result;
});

export const uploadAssetWithProjectKey = (
  dataDirectory: string,
  input: AssetUploadInput,
  upload: (input: AssetUploadInput) => Effect.Effect<AssetUploadResult>,
  storageWarning: Effect.Effect<void>,
) =>
  rememberingCreator(
    dataDirectory,
    input,
    { type: input.creatorType, id: input.creatorId },
    upload,
    storageWarning,
  );

export const publishWithProjectKey = (
  dataDirectory: string,
  input: PublishInput,
  publish: (input: PublishInput) => Effect.Effect<PublishResult>,
  storageWarning: Effect.Effect<void>,
) => rememberingCreator(dataDirectory, input, input.assets?.creator, publish, storageWarning);
