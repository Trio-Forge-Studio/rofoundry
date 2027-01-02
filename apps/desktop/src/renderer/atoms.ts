import { registry as appRegistry, messagesAtom } from "./i18n/runtime.ts";
import type {
  BranchReview,
  FollowUp,
  MapAction,
  NewProject,
  SetupStep,
  ProjectId,
  ProjectSettings,
  PublishTarget,
  QueuedMessage,
  ResourcePreset,
  ResourceState,
  StartThreadInput,
  TurnInput,
} from "@rofoundry/contracts";
import { maxTurnImages, ThreadError, ThreadId } from "@rofoundry/contracts";
import { connect } from "@rofoundry/contracts/client";
import { Diagnostics, log } from "@rofoundry/contracts/diagnostics";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import type { UpdateSnapshot, UpdateTrack } from "../shared/updates.ts";
import { DesktopBootstrap } from "../shared/bootstrap.ts";
import { syncAgentModels } from "./providerSettings.ts";
import { acceptStartedThread, draftMessage, type DraftId } from "./drafts.ts";
import { attachFiles } from "./draftFiles.ts";
import {
  draftImages,
  forgetDraftImages,
  imageProblem,
  preparingImages,
  storedImage,
} from "./draftImages.ts";
import { withThreadUsage } from "./threadUsage.ts";
import { forgetWorkspaceValues } from "./workspaceStorage.ts";

declare global {
  interface Window {
    readonly rofoundry: {
      readonly systemLanguages: () => readonly string[];
      readonly onUpdate: (receive: (state: UpdateSnapshot) => void) => () => void;
      readonly setUpdateTrack: (track: UpdateTrack) => Promise<boolean>;
      readonly checkUpdate: () => Promise<void>;
      readonly restartUpdate: () => Promise<void>;
      readonly setBadge: (input: {
        count: number;
        image: string | null;
        attention: boolean;
      }) => Promise<void>;
      readonly setCaptionColor: (color: string) => Promise<void>;
      readonly apiKeySettings: (
        input: import("@rofoundry/contracts/ipc").ApiKeySettings,
      ) => Promise<import("@rofoundry/contracts/ipc").ApiKeyStatus>;
      /** Null answers a key that was forgotten. */
      readonly connectGame: (
        input: import("@rofoundry/contracts/ipc").GameConnection,
      ) => Promise<import("@rofoundry/contracts/ipc").GameConnectionResult | null>;
      readonly connectElevenLabs: (
        input: import("@rofoundry/contracts/ipc").ElevenLabsConnection,
      ) => Promise<import("@rofoundry/contracts/ipc").ConnectionResult>;
      readonly acceptPublication: (
        input: import("@rofoundry/contracts").PublishInput,
      ) => Promise<unknown>;
      readonly acceptAssetUpload: (
        input: import("@rofoundry/contracts/ipc").AssetUploadInput,
      ) => Promise<import("@rofoundry/contracts/ipc").AssetUploadResult>;
      /** The creator that received the project's last asset upload. */
      readonly assetCreator: (
        projectId: import("@rofoundry/contracts").ProjectId,
      ) => Promise<import("@rofoundry/contracts/ipc").AssetCreator | null>;
      readonly revealFolder: (path: string) => Promise<boolean>;
      readonly chooseFolder: () => Promise<string | undefined>;
      /** Folders to attach to a message, or none when the user cancels. */
      readonly chooseAttachedFolders: () => Promise<string[]>;
      /** The path of a picked or dropped file, or "" for one that has no file on disk. */
      readonly pathForFile: (file: File) => string;
      readonly listWsl: () => Promise<string[]>;
      readonly switchEngine: (distro: string | null) => Promise<boolean>;
      readonly bootstrap: () => Promise<unknown>;
    };
  }
}

class BootstrapError extends Schema.TaggedError<BootstrapError>()("BootstrapError", {
  cause: Schema.Defect(),
}) {}

const makeClient = Effect.gen(function* () {
  const { connection, ...desktop } = yield* Effect.tryPromise({
    try: () => window.rofoundry.bootstrap(),
    catch: (cause) => new BootstrapError({ cause }),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(DesktopBootstrap)));
  const client = yield* connect(connection);
  yield* log("session.ready");
  return { client, desktop };
}).pipe(Effect.withSpan("Session.bootstrap"));

export class Session extends Context.Service<Session, Effect.Success<typeof makeClient>>()(
  "@rofoundry/desktop/renderer/Session",
) {
  static readonly layer = Layer.effect(Session, makeClient);
}

export const runtime = Atom.runtime(Session.layer.pipe(Layer.provideMerge(Diagnostics.layer)));

export const updateAtom = Atom.make((ctx): UpdateSnapshot => {
  ctx.addFinalizer(window.rofoundry.onUpdate((state) => ctx.setSelf(state)));
  return { status: "unavailable", track: "stable" };
});

export const appInfoAtom = runtime
  .atom(
    Effect.gen(function* () {
      const { client, desktop } = yield* Session;
      return { ...desktop, ...(yield* client.serverInfo()) };
    }),
  )
  .pipe(Atom.keepAlive);

export const licenseAtom = runtime
  .atom(Stream.unwrap(Session.useSync(({ client }) => client.watchLicense())))
  .pipe(Atom.keepAlive);
export const checkLicenseAtom = runtime.fn(() =>
  Session.use(({ client }) => client.checkLicense()),
);
export const openLicensePageAtom = runtime.fn(() =>
  Session.use(({ client }) => client.openLicensePage()),
);
// The server refuses the model settings without a license, so the licensed workspace sends them.
export const agentModelsAtom = runtime.atom(
  Session.use(({ client }) => syncAgentModels(client.setAgentModels)),
);

export const engineAtom = runtime.atom(Session.useSync(({ desktop }) => desktop));
export const telemetrySettingAtom = runtime.atom(
  Session.use(({ client }) => client.telemetrySetting()),
);
export const setTelemetryAtom = runtime.fn((enabled: boolean) =>
  Session.use(({ client }) => client.setTelemetry({ enabled })),
);
export const projectsAtom = runtime.atom(Session.use(({ client }) => client.listProjects()));

export const pauseProjectAtom = Atom.family((projectId: ProjectId) =>
  runtime
    .fn((paused: boolean, { registry }) =>
      Session.use(({ client }) =>
        paused ? client.pauseProject({ projectId }) : client.resumeProject({ projectId }),
      ).pipe(Effect.ensuring(Effect.sync(() => registry.refresh(projectsAtom)))),
    )
    .pipe(Atom.keepAlive),
);

/** Deletes a project on disk, then what this window stored for it and its threads. */
export const deleteProjectAtom = runtime.fn((projectId: ProjectId, { registry }) =>
  Session.use(({ client }) => client.deleteProject({ projectId })).pipe(
    Effect.flatMap((threadIds) => {
      const ids = [projectId, ...threadIds];
      forgetWorkspaceValues(registry, ids);
      return Effect.promise(() => forgetDraftImages(ids));
    }),
    Effect.ensuring(Effect.sync(() => registry.refresh(projectsAtom))),
  ),
);

const lastResourcesAtom = Atom.make<ResourceState | undefined>(undefined).pipe(Atom.keepAlive);
const liveResourcesAtom = runtime.atom((get) =>
  Stream.unwrap(Session.useSync(({ client }) => client.watchResources())).pipe(
    Stream.tap((state) => Effect.sync(() => get.set(lastResourcesAtom, state))),
  ),
);
/** The server samples only while this is mounted, so it shows the last sample until a new one. */
export const resourcesAtom = Atom.make((get) => {
  const live = get(liveResourcesAtom);
  const last = get.once(lastResourcesAtom);
  return last && AsyncResult.isInitial(live) ? AsyncResult.success(last, { waiting: true }) : live;
});
export const resourcePresetAtom = runtime
  .atom(Session.use(({ client }) => client.resourcePreset()))
  .pipe(Atom.optimistic, Atom.keepAlive);
/** Shows the preset at once, and goes back to the saved one when the server refuses it. */
export const setResourcePresetAtom = resourcePresetAtom.pipe(
  Atom.optimisticFn({
    reducer: (_, preset: ResourcePreset) => AsyncResult.success(preset),
    fn: runtime.fn((preset: ResourcePreset) =>
      Session.use(({ client }) => client.setResourcePreset({ preset })),
    ),
  }),
  Atom.keepAlive,
);

export const exchangeRatesAtom = runtime
  .atom(Session.use(({ client }) => client.exchangeRates()))
  .pipe(Atom.setIdleTTL("1 hour"), Atom.swr({ staleTime: "15 minutes" }));

export const projectUpdates = Atom.family((projectId: ProjectId) => {
  const field = <K extends keyof ProjectSettings>(key: K) =>
    runtime.fn((value: Required<ProjectSettings>[K]) =>
      Session.use(({ client }) => client.updateProject({ projectId, settings: { [key]: value } })),
    );
  return {
    name: field("name"),
    icon: field("icon"),
    defaultModel: field("defaultModel"),
    game: field("game"),
  };
});

/** What Roblox says now about a project's connected game. Null without a game. */
export const gameStatusAtom = Atom.family((projectId: ProjectId) =>
  Atom.family((universeId: string | null) =>
    Atom.make(
      universeId === null
        ? Effect.succeed(null)
        : Effect.promise(() =>
            window.rofoundry.connectGame({ projectId, action: { type: "read", universeId } }),
          ),
    ),
  ),
);

export const projectAvailableAtom = Atom.family((projectId: ProjectId) =>
  runtime.atom(Session.use(({ client }) => client.projectAvailable({ projectId }))),
);
export const openFolderAtom = runtime.fn((input: { folder: string; replace?: ProjectId }) =>
  Session.use(({ client }) => client.openFolder(input)),
);
export const searchThreadsAtom = Atom.family((projectId: ProjectId) =>
  runtime.fn((query: string) =>
    Session.use(({ client }) => client.searchThreads({ projectId, query })),
  ),
);
export const setupStepAtom = Atom.make<SetupStep>("checking");
export const createProjectAtom = runtime.fn((input: NewProject, { registry }) => {
  registry.set(setupStepAtom, "checking");
  return Session.use(({ client }) =>
    client.createProject(input, (step) => registry.set(setupStepAtom, step)),
  );
});

export const threadsAtom = Atom.family((projectId: ProjectId) =>
  runtime
    .atom(Stream.unwrap(Session.useSync(({ client }) => client.watchThreads({ projectId }))))
    .pipe(Atom.setIdleTTL("5 minutes")),
);
export const threadAlertsAtom = runtime.atom(
  Stream.unwrap(Session.useSync(({ client }) => client.watchThreadAlerts())),
);
export const threadActivityAtom = runtime.atom(
  Stream.unwrap(Session.useSync(({ client }) => client.watchThreadActivity())),
);
export const conversationAtom = Atom.family((threadId: ThreadId) =>
  runtime
    .atom(
      Stream.unwrap(Session.useSync(({ client }) => client.watchThread({ threadId }))).pipe(
        withThreadUsage,
      ),
    )
    // Going back to a thread shows it at once.
    .pipe(Atom.setIdleTTL("5 minutes")),
);
export const readHistoryAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((input: { before: string; all: boolean }) =>
    Session.use(({ client }) => client.readHistory({ threadId, ...input })),
  ),
);
/**
 * An image sent with a turn as a data URL, keyed by `<thread>/<image>`. The key
 * of its thumbnail ends in `/thumbnail`.
 */
export const turnImageAtom = Atom.family((key: string) => {
  const [thread = "", imageId = "", size] = key.split("/");
  const threadId = ThreadId.make(thread);
  return runtime
    .atom(
      Session.use(({ client }) =>
        client.turnImage({ threadId, imageId, ...(size === "thumbnail" && { thumbnail: true }) }),
      ),
    )
    .pipe(Atom.setIdleTTL("5 minutes"));
});
/** A file a reply names, keyed by the JSON of its thread, its path and the reply's folders. */
export const filePreviewAtom = Atom.family((key: string) => {
  const [threadId, path, folders]: [ThreadId, string, string[]] = JSON.parse(key);
  return runtime.atom(Session.use(({ client }) => client.previewFile({ threadId, path, folders })));
});
export const startThreadAtom = Atom.family((id: DraftId) =>
  runtime
    .fn((input: StartThreadInput & { projectId: ProjectId }, { registry }) =>
      Effect.gen(function* () {
        const { client } = yield* Session;
        const thread = yield* client.startThread(input);
        // The draft shows the message until the thread can, so the panel never goes blank between.
        const conversation = conversationAtom(thread.id);
        yield* AtomRegistry.mount(registry, conversation);
        yield* AtomRegistry.getResult(registry, conversation).pipe(
          Effect.timeout("2 seconds"),
          Effect.ignore,
        );
        acceptStartedThread(registry, id, thread, input);
      }).pipe(Effect.scoped),
    )
    .pipe(Atom.keepAlive),
);
export const sendMessageAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((input: TurnInput & { followUp?: FollowUp }) =>
    Session.use(({ client }) => client.sendMessage({ threadId, ...input })),
  ),
);
export const editQueuedAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((input: { id: string; prompt: string }) =>
    Session.use(({ client }) => client.editQueuedMessage({ threadId, ...input })),
  ),
);
export const removeQueuedAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((id: string) =>
    Session.use(({ client }) => client.removeQueuedMessage({ threadId, id })),
  ),
);
/**
 * Takes a queued message back into the composer with its images, files and folders. The message leaves the queue
 * first, so one that already went out stays out of the composer.
 */
export const takeQueuedAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((message: QueuedMessage, { registry }) =>
    Session.use(({ client }) =>
      Effect.gen(function* () {
        const images = draftImages(threadId);
        const stored = message.images ?? [];
        const full = () =>
          registry.get(images).length + registry.get(preparingImages(threadId)) + stored.length >
          maxTurnImages;
        if (full()) {
          registry.set(imageProblem(threadId), "count");
          return;
        }
        const taken = yield* Effect.forEach(
          stored,
          (image) =>
            Effect.all([
              client.turnImage({ threadId, imageId: image.id }),
              client.turnImage({ threadId, imageId: image.id, thumbnail: true }),
            ]).pipe(Effect.map(([url, thumbnail]) => storedImage(image, url, thumbnail))),
          { concurrency: 4 },
        );
        // Images added to the composer while these were read leave the message in the queue.
        if (full()) {
          registry.set(imageProblem(threadId), "count");
          return;
        }
        yield* client.removeQueuedMessage({ threadId, id: message.id });
        attachFiles(registry, threadId, message.files ?? []);
        const text = draftMessage(threadId);
        const current = registry.get(text);
        registry.set(text, [current, message.prompt].filter(Boolean).join("\n\n") || undefined);
        const all = [...registry.get(images), ...taken];
        if (all.length > maxTurnImages) registry.set(imageProblem(threadId), "count");
        registry.set(images, all.slice(0, maxTurnImages));
      }),
    ),
  ),
);
export const sendQueuedAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((id: string) =>
    Session.use(({ client }) => client.sendQueuedMessage({ threadId, id })),
  ),
);
export const interruptAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn(() => Session.use(({ client }) => client.interrupt({ threadId }))),
);
export const pauseThreadAtom = Atom.family((threadId: ThreadId) =>
  runtime
    .fn(() => Session.use(({ client }) => client.pauseThread({ threadId })))
    .pipe(Atom.keepAlive),
);
export const resumeThreadAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn(() => Session.use(({ client }) => client.resumeThread({ threadId }))),
);
export const markThreadSeenAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn(() => Session.use(({ client }) => client.markThreadSeen({ threadId }))),
);
export const respondAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((input: { requestId: string; allow: boolean }) =>
    Session.use(({ client }) => client.respond({ threadId, ...input })),
  ),
);

export const studioPluginAtom = runtime.atom(Session.use(({ client }) => client.studioPlugin()));
export const installStudioPluginAtom = runtime.fn(() =>
  Session.use(({ client }) => client.installStudioPlugin()),
);
export const setStudioPanelAtom = runtime.fn((open: boolean) =>
  Session.use(({ client }) => client.setStudioPanel({ open })),
);

export const studioAtom = runtime.atom(
  Stream.unwrap(Session.useSync(({ client }) => client.watchStudio())),
);
export const setStudioMemoryThresholdAtom = runtime.fn((memoryThresholdGiB: number | null) =>
  Session.use(({ client }) => client.setStudioMemoryThreshold({ memoryThresholdGiB })),
);
export const openStudioAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn(() => Session.use(({ client }) => client.openStudio({ threadId }))),
);
export const closeStudioAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn(() => Session.use(({ client }) => client.closeStudio({ threadId }))),
);
export const mapReviewAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn((action: MapAction) =>
    Session.use(({ client }) => client.mapReview({ threadId, action })),
  ),
);
export const branchReviewAtom = Atom.family((threadId: ThreadId) =>
  runtime.fn(() => Session.use(({ client }) => client.branchReview({ threadId }))),
);
export const mergeBranchAtom = runtime.fn(
  (input: Pick<BranchReview, "threadId" | "commit" | "baseCommit" | "baseBranch">) =>
    Session.use(({ client }) => client.mergeBranch(input)),
);
export const reviewCaptureAtom = (input: {
  threadId: ThreadId;
  commit: string;
  round: string;
  name: string;
}) => runtime.atom(Session.use(({ client }) => client.reviewCapture(input)));
export const reviewFilmAtom = (input: { threadId: ThreadId; commit: string; round: string }) =>
  runtime
    .atom(
      Session.use(({ client }) => client.reviewFilm(input)).pipe(
        Effect.flatMap((data) =>
          Effect.acquireRelease(
            Effect.try({
              try: () =>
                URL.createObjectURL(new Blob([Uint8Array.fromBase64(data)], { type: "video/mp4" })),
              catch: () =>
                new ThreadError({ reason: appRegistry.get(messagesAtom).workspace.filmError }),
            }),
            (url) => Effect.sync(() => URL.revokeObjectURL(url)),
          ),
        ),
      ),
    )
    .pipe(Atom.setIdleTTL(0));
export const requestReviewAtom = runtime.fn(
  (input: { threadId: ThreadId; target: PublishTarget }) =>
    Session.use(({ client }) => client.requestReview(input)),
);
export const reviewAtom = Atom.family((threadId: ThreadId) =>
  runtime.atom(Stream.unwrap(Session.useSync(({ client }) => client.watchReview({ threadId })))),
);

export const declineReviewAtom = runtime.fn((input: { threadId: ThreadId; requestId: string }) =>
  Session.use(({ client }) => client.declineReview(input)),
);

export const changesAtom = Atom.family((threadId: ThreadId) =>
  runtime.atom(Session.use(({ client }) => client.threadChanges({ threadId }))),
);
