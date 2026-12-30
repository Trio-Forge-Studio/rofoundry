import { homedir } from "node:os";
import { host, inLinuxEngine } from "./wsl/Channel.ts";
import * as Schema from "effect/Schema";
import * as Queue from "effect/Queue";
import type { FileSystem } from "effect/FileSystem";
import {
  type Project,
  type ProjectError,
  type SetupStep,
  StudioPlugin,
  type ThreadId,
} from "@rofoundry/contracts";
import * as MapEdits from "./threads/MapEdits.ts";
import * as Memory from "./projects/Memory.ts";
import * as Stream from "effect/Stream";
import { changes } from "./threads/Changes.ts";
import * as FilePreviews from "./threads/FilePreviews.ts";
import * as Stories from "./threads/Stories.ts";
import * as Crypto from "node:crypto";
import * as Http from "node:http";
import * as Path from "node:path";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import {
  type AssetRevision,
  type Connection,
  Hub,
  PluginError,
  RPC_PATH,
  STORY_PATH,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { bundledPlugin, installPlugin, studioPlugin, setOpenPanel } from "./studio/Plugin.ts";
import * as Providers from "./providers/Providers.ts";
import * as Orchestrator from "./mcp/Orchestrator.ts";
import { makeUsage } from "./providers/Usage.ts";
import { makeExchangeRates } from "./ExchangeRates.ts";
import * as Approvals from "./publishing/Approvals.ts";
import { makeServices } from "./threads/Runtime.ts";
import * as Resources from "./resources/Resources.ts";
import * as StudioHost from "./threads/StudioHost.ts";
import * as Threads from "./threads/Threads.ts";
import * as Database from "./persistence/Database.ts";
import { create, type Starter } from "./projects/CreateProject.ts";
import { checkSeparate, eraseProject } from "./projects/DeleteProject.ts";
import { available, openFolder } from "./projects/OpenProject.ts";
import { ProjectStore } from "./projects/ProjectStore.ts";
import * as BranchReview from "./worktrees/BranchReview.ts";
import { reviewCapture, reviewFilm } from "./playtest/Evidence.ts";
import { problem } from "./threads/Conversation.ts";
import * as Library from "./assets/Library.ts";
import { acceptedMessage, artComment, commentMessage } from "./assets/Verdict.ts";
import { assetTools, referenceTool } from "./assets/AssetTools.ts";
import { listenAssetUploads } from "./assets/AssetApprovals.ts";
import { generate, inspect, keyedImageGenerators } from "./assets/Providers.ts";
import { uploadRobloxAsset } from "./assets/RobloxAssets.ts";
import { readGameMap } from "./assets/GameMap.ts";
import * as VfxFiles from "./assets/VfxFiles.ts";
import * as Art from "./art/Art.ts";
import { DictationCleanup } from "./speech/Cleanup.ts";
import { SpeechEngine } from "./speech/Engine.ts";
import { ModelStore } from "./speech/ModelStore.ts";
import { Speech } from "./speech/Speech.ts";
import { removeLinuxModels, speechHandlers } from "./speech/SpeechServer.ts";
import { Telemetry } from "./telemetry/Telemetry.ts";
import * as Account from "./account/Account.ts";
import { License, type LicenseOptions } from "./account/License.ts";

const pluginAction = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      new PluginError({
        message: cause instanceof Error ? cause.message : "Could not access the Studio plugin.",
      }),
  });

export const layer = (
  dataDirectory: string,
  migrationsFolder: string,
  starter: Starter,
  speechWorker: string,
  injected: {
    cloudOrigin?: string | null;
    license?: Omit<LicenseOptions, "origin">;
    threads?: Threads.Services;
    studio?: Effect.Success<ReturnType<typeof StudioHost.make>>;
  } = {},
) => {
  const databasePath = Path.join(dataDirectory, "rofoundry.sqlite");
  const handlers = Hub.toLayer(
    Effect.gen(function* () {
      const projects = yield* ProjectStore;
      const telemetry = yield* Telemetry;
      const speech = yield* Speech;
      const cleanup = yield* DictationCleanup;
      const sql = yield* SqliteClient.SqliteClient;
      const canLaunch = yield* Threads.launchGuard;
      const studio = injected.studio ?? (yield* StudioHost.make(dataDirectory, { canLaunch }));
      const resources = yield* Resources.make(dataDirectory, studio.processes);
      const maps = MapEdits.make(dataDirectory, studio.connected);
      const stories = yield* Stories.Stories;
      const branches = yield* BranchReview.make(dataDirectory);
      const memory = Memory.make(dataDirectory);
      const catalog = Providers.agentCatalog();
      const lifetime = yield* Effect.scope;
      if (inLinuxEngine) yield* removeLinuxModels(dataDirectory).pipe(Effect.forkIn(lifetime));
      const account = Account.make({ origin: injected.cloudOrigin ?? null });
      const license = yield* License;
      const orchestrator = Orchestrator.make(catalog);
      const shareAsset = (revision: Parameters<typeof account.contribute>[0], data: Buffer) =>
        account.contribute(revision, data).pipe(
          Effect.catch(() => Effect.logWarning("Community asset contribution failed.")),
          Effect.forkIn(lifetime),
          Effect.asVoid,
        );
      const approvals = yield* Approvals.make(dataDirectory, undefined, {
        upload: uploadRobloxAsset,
        share: (uploads, folder) =>
          Effect.forEach(
            uploads,
            ({ revision }) =>
              Art.contribution(folder, revision).pipe(
                Effect.flatMap((data) =>
                  data
                    ? shareAsset(
                        {
                          kind: revision.kind,
                          mime: "model/gltf-binary",
                          sha256: revision.preview,
                        },
                        data,
                      )
                    : Effect.void,
                ),
                Effect.catch(() => Effect.logWarning("Community asset contribution failed.")),
              ),
            { discard: true },
          ),
      });
      const library = Library.make(dataDirectory, {
        catalog,
        generate,
        inspect,
        keyedImageGenerators,
        upload: uploadRobloxAsset,
        contribute: shareAsset,
      });
      const services: Threads.Services =
        injected.threads ??
        (yield* makeServices(
          dataDirectory,
          [
            ...studio.tools,
            approvals.tool,
            ...orchestrator.tools,
            ...assetTools(library, account.community, catalog),
            referenceTool(account.references),
            VfxFiles.validationTool((id, projectId) => verified(id, projectId), starter.template),
            ...Art.tools((id, projectId) => verified(id, projectId), starter.template),
          ],
          memory,
        ).pipe(Effect.orDie));
      const {
        verified,
        verifiedWorkspace,
        getProject,
        agents,
        syncRestarts,
        tell,
        deleteProject,
        holdProject,
        ...threads
      } = yield* Threads.make(services, catalog.allows, approvals.pendingThreads, studio.release);
      yield* orchestrator.bind(agents);
      yield* Approvals.listen(approvals, verified);
      const assets = (id: Parameters<typeof getProject>[0]) =>
        getProject(id).pipe(Effect.map((project) => library.forProject(project.id)));
      /** Wakes a thread with an Accept. A paused thread can read the result with its tools. */
      const announce = (threadId: ThreadId, message: string) =>
        tell(threadId, message).pipe(
          Effect.catch(() => Effect.logWarning("Could not tell the thread about its asset.")),
          Effect.forkIn(lifetime),
          Effect.asVoid,
        );
      const tellAccepted = (assetId: string, revision: AssetRevision) =>
        revision.threadId
          ? announce(revision.threadId, acceptedMessage(assetId, revision))
          : Effect.void;
      yield* listenAssetUploads((input) =>
        holdProject(
          input.projectId,
          assets(input.projectId).pipe(
            Effect.flatMap((store) => store.upload(input)),
            Effect.tap((revision) => tellAccepted(input.assetId, revision)),
            Effect.map(({ robloxId }) => robloxId),
          ),
        ),
      );
      return {
        ...threads,
        listVfx: ({ threadId }) =>
          verified(threadId).pipe(Effect.flatMap(({ folder }) => VfxFiles.list(folder))),
        listArt: ({ threadId }) =>
          verified(threadId).pipe(Effect.flatMap(({ folder }) => Art.list(folder))),
        commentArt: ({ threadId, file, comment }) =>
          verified(threadId).pipe(
            Effect.flatMap(({ folder }) => Art.find(folder, file)),
            Effect.flatMap((entry) => tell(threadId, artComment(entry.file, comment))),
          ),
        artPreview: (input) =>
          verified(input.threadId).pipe(Effect.flatMap(({ folder }) => Art.preview(folder, input))),
        listStories: ({ threadId }) =>
          verified(threadId).pipe(Effect.flatMap(({ folder }) => stories.catalog(folder))),
        storyBundle: ({ threadId, story, rebuild, cachedRevision }) =>
          Stream.unwrap(
            verified(threadId).pipe(
              Effect.flatMap((thread) => stories.open(thread, story, rebuild, cachedRevision)),
            ),
          ),
        storyThumbnail: ({ threadId, story, catalogRevision, force }) =>
          verified(threadId).pipe(
            Effect.flatMap((thread) => stories.thumbnail(thread, story, catalogRevision, force)),
          ),
        watchThread: ({ threadId, initialHistoryOnly }) => {
          const updates = threads.watchThread({ threadId });
          if (!initialHistoryOnly) return updates;
          return Stream.map(updates, (update, index) => {
            if (index === 0) return update;
            const { before: _before, earlierUsage: _earlierUsage, ...delta } = update;
            return delta;
          });
        },
        setAgentModels: (input) =>
          catalog
            .setAgentModels(input)
            .pipe(
              Effect.andThen(
                syncRestarts(input.continueAfterRestart ?? true).pipe(Effect.forkIn(lifetime)),
              ),
              Effect.asVoid,
            ),
        gameMap: ({ projectId, threadId }) =>
          Effect.gen(function* () {
            const project = yield* getProject(projectId);
            const thread = threadId ? yield* verified(threadId, project.id) : undefined;
            if (!thread && !(yield* available(project)))
              return yield* problem("The project folder is unavailable.");
            return yield* Effect.tryPromise({
              try: () => readGameMap(thread?.folder ?? project.folder),
              catch: () => problem("Could not read the game systems in this project."),
            });
          }),
        communityBrowse: (query) =>
          account.community.browse({ ...query, includeVfx: true, includeMotion: true }),
        communityImportWorktree: ({ projectId, threadId, id, kind }) =>
          verified(threadId, projectId).pipe(
            Effect.flatMap(({ folder }) => account.community.importWorktree(folder, id, kind)),
          ),
        communityFile: ({ id }) => account.community.preview(id),
        communityAction: ({ input }) => account.community.action(input),
        communityImport: ({ projectId, id }) =>
          assets(projectId).pipe(
            Effect.flatMap((store) => account.community.importApproved(store, id)),
          ),
        watchAssets: ({ projectId }) =>
          Stream.unwrap(assets(projectId).pipe(Effect.map((store) => store.watch))),
        generateAssets: ({ projectId, request }) =>
          assets(projectId).pipe(Effect.flatMap((store) => store.generate(request))),
        saveAssets: ({ projectId, items }) =>
          assets(projectId).pipe(Effect.flatMap((store) => store.save(items))),
        assetFile: ({ projectId, sampleId }) =>
          assets(projectId).pipe(Effect.flatMap((store) => store.file(sampleId))),
        favoriteAsset: ({ projectId, assetId, value }) =>
          assets(projectId).pipe(Effect.flatMap((store) => store.favorite(assetId, value))),
        acceptAsset: ({ projectId, contribute, ...ref }) =>
          assets(projectId).pipe(
            Effect.flatMap((store) => store.accept(ref, contribute)),
            Effect.flatMap((revision) => tellAccepted(ref.assetId, revision)),
          ),
        commentAsset: ({ projectId, comment, ...ref }) =>
          assets(projectId).pipe(
            Effect.flatMap((store) => store.latest(ref)),
            Effect.flatMap((revision) =>
              revision.threadId
                ? tell(revision.threadId, commentMessage(ref.assetId, revision, comment))
                : Effect.fail(problem("No thread made this asset.")),
            ),
          ),
        watchMemory: ({ projectId }) =>
          Stream.unwrap(
            getProject(projectId).pipe(
              Effect.map((project) => memory.forProject(project.id).watch),
            ),
          ),
        saveFact: ({ projectId, fact, previous }) =>
          getProject(projectId).pipe(
            Effect.flatMap((project) => memory.forProject(project.id).save(fact, previous, "You")),
          ),
        deleteFact: ({ projectId, previous }) =>
          getProject(projectId).pipe(
            Effect.flatMap((project) => memory.forProject(project.id).remove(previous)),
          ),
        providerInfo: ({ provider, limits }) => Providers.info(provider, limits),
        providerInstall: ({ provider }) => Providers.install(provider),
        providerLogin: ({ provider }) => Providers.login(provider),
        providerLogout: ({ provider }) => Providers.logout(provider),
        accountStatus: () => account.status,
        // The license follows the session, so it is settled before the window hears of either.
        accountSignIn: () =>
          account
            .signIn()
            .pipe(Stream.tap((step) => (step.step === "signedIn" ? license.refresh : Effect.void))),
        accountSignOut: () => Effect.ensuring(account.signOut, license.refresh),
        watchLicense: () => license.watch,
        checkLicense: () => license.refresh,
        openLicensePage: () => license.openPage,
        providerUsage: makeUsage(),
        exchangeRates: makeExchangeRates(),
        declineReview: approvals.decline,
        watchReview: ({ threadId }) =>
          Stream.unwrap(verified(threadId).pipe(Effect.map(approvals.watch))),
        requestReview: ({ threadId, target }) =>
          verified(threadId).pipe(Effect.flatMap((thread) => approvals.request(thread, target))),
        branchReview: ({ threadId }) =>
          Effect.gen(function* () {
            const { thread, project } = yield* verifiedWorkspace(threadId);
            return yield* branches.review(thread, project);
          }),
        mergeBranch: (input) =>
          Effect.gen(function* () {
            const { thread, project } = yield* verifiedWorkspace(input.threadId);
            yield* branches.merge(thread, project, input);
          }),
        reviewFilm: ({ threadId, commit, round }) =>
          verified(threadId).pipe(
            Effect.flatMap((thread) =>
              Effect.tryPromise({
                try: () => reviewFilm(dataDirectory, thread, commit, round),
                catch: () => problem("This film is no longer available for the reviewed commit."),
              }),
            ),
          ),
        reviewCapture: ({ threadId, commit, round, name }) =>
          verified(threadId).pipe(
            Effect.flatMap((thread) =>
              Effect.tryPromise({
                try: () => reviewCapture(dataDirectory, thread, commit, round, name),
                catch: () =>
                  problem("This capture is no longer available for the reviewed commit."),
              }),
            ),
          ),
        mapReview: ({ threadId, action }) =>
          verified(threadId).pipe(
            Effect.flatMap((thread) =>
              thread.paused && action.type !== "read"
                ? Effect.fail(problem("Resume this thread before editing the map."))
                : maps(thread, action),
            ),
          ),
        previewFile: ({ threadId, path, folders }) =>
          verified(threadId).pipe(
            Effect.flatMap(({ folder }) => FilePreviews.read(folder, path, folders)),
          ),
        threadChanges: ({ threadId }) => verified(threadId).pipe(Effect.flatMap(changes)),
        studioPlugin: () =>
          pluginAction(() =>
            inLinuxEngine
              ? host(StudioPlugin, "plugin")
              : studioPlugin(dataDirectory, bundledPlugin(), process.env),
          ),
        installStudioPlugin: () =>
          pluginAction(async () => {
            if (inLinuxEngine) return host(Schema.Void, "repair");
            const source = bundledPlugin();
            await installPlugin(source, process.env);
            const info = await studioPlugin(dataDirectory, source, process.env);
            if (info.status !== "current")
              throw new PluginError({
                message:
                  "Could not finish installing the Studio plugin. Check folder permissions and try again.",
              });
          }),
        setStudioPanel: ({ open }) =>
          pluginAction(() =>
            inLinuxEngine ? host(Schema.Void, "panel", [open]) : setOpenPanel(dataDirectory, open),
          ),
        watchStudio: () => studio.watch,
        watchResources: () => resources.watch,
        resourcePreset: () => resources.preset,
        setResourcePreset: ({ preset }) => resources.setPreset(preset),
        setStudioMemoryThreshold: ({ memoryThresholdGiB }) =>
          studio.setMemoryThreshold(memoryThresholdGiB),
        openStudio: ({ threadId }) =>
          canLaunch(threadId).pipe(
            Effect.andThen(verified(threadId)),
            Effect.flatMap((thread) => studio.open({ threadId, folder: thread.folder })),
          ),
        closeStudio: ({ threadId }) => studio.close(threadId),
        openFolder,
        deleteProject: ({ projectId }) =>
          Effect.gen(function* () {
            yield* checkSeparate(dataDirectory, yield* getProject(projectId), yield* projects.list);
            return yield* deleteProject(projectId, (project, threadIds) =>
              approvals
                .forget(projectId)
                .pipe(
                  Effect.andThen(
                    library.remove(projectId, eraseProject(dataDirectory, project, threadIds)),
                  ),
                ),
            );
          }),
        projectAvailable: ({ projectId }) => getProject(projectId).pipe(Effect.flatMap(available)),
        importImage: ({ projectId, ...input }) =>
          assets(projectId).pipe(Effect.flatMap((store) => store.importImage(input))),
        renameAsset: ({ projectId, assetId, name }) =>
          assets(projectId).pipe(Effect.flatMap((store) => store.renameAsset(assetId, name))),
        createProject: (input) =>
          Stream.callback<Project | SetupStep, ProjectError, FileSystem | ProjectStore>((queue) =>
            create(starter, input, (step) => Queue.offerUnsafe(queue, step)).pipe(
              Effect.flatMap((project) => Queue.offer(queue, project)),
              Effect.matchCauseEffect({
                onSuccess: () => Queue.end(queue),
                onFailure: (cause) => Queue.failCause(queue, cause),
              }),
              Effect.forkScoped,
            ),
          ),
        listProjects: () => projects.list,
        telemetrySetting: () => telemetry.setting,
        setTelemetry: ({ enabled }) => telemetry.set(enabled),
        ...speechHandlers(speech),
        cleanupDictation: (input) => cleanup.clean(input),
        updateProject: ({ projectId, settings }) => projects.update(projectId, settings),
        serverInfo: () =>
          Effect.gen(function* () {
            const rows = yield* sql<{
              readonly version: string;
            }>`SELECT sqlite_version() AS version`.pipe(Effect.orDie);
            return {
              nodeVersion: process.versions.node,
              sqliteVersion: rows[0]?.version ?? "unknown",
              dataDirectory,
              databasePath,
              ...(inLinuxEngine ? { linuxProjects: Path.join(homedir(), "Rofoundry") } : {}),
            };
          }),
      };
    }),
  );
  return handlers.pipe(
    Layer.provideMerge(
      License.gate.pipe(
        Layer.provideMerge(
          License.layer({
            publicKey: null,
            ...injected.license,
            origin: injected.cloudOrigin ?? null,
          }),
        ),
      ),
    ),
    Layer.provideMerge(
      Stories.Stories.layer(
        dataDirectory,
        Path.resolve(migrationsFolder, "../../desktop/dist-electron/rur"),
      ),
    ),
    Layer.provide(Speech.layer),
    Layer.provide(
      Telemetry.layer(
        inLinuxEngine ? process.env.ROFOUNDRY_TELEMETRY_HOME : dataDirectory,
        injected.cloudOrigin ?? null,
      ),
    ),
    Layer.provide(DictationCleanup.layer(dataDirectory)),
    Layer.provide(ModelStore.layer(dataDirectory)),
    Layer.provide(SpeechEngine.layer({ workerPath: speechWorker })),
    Layer.provide(ProjectStore.layer),
    Layer.provide(NodeFileSystem.layer),
    Layer.provide(Database.layer({ filename: databasePath, migrationsFolder })),
    Layer.merge(RpcSerialization.layerJson),
    Layer.merge(
      NodeHttpServer.layerServer(() => Http.createServer(), {
        host: "127.0.0.1",
        port: 0,
        gracefulShutdownTimeout: "1 second",
      }),
    ),
  );
};

const storyPart = new RegExp("^" + STORY_PATH + "/([^/?#]+)/([^/?#]+)$");

export const listen = Effect.gen(function* () {
  const rpc = yield* RpcServer.toHttpEffectWebsocket(Hub);
  const server = yield* HttpServer.HttpServer;
  const stories = yield* Stories.Stories;
  if (!("port" in server.address)) return yield* Effect.die("Expected IPv4 loopback");
  const connection: Connection = {
    port: server.address.port,
    token: Crypto.randomBytes(32).toString("hex"),
  };

  const identity = Crypto.createHash("sha256").update(connection.token).digest("hex");
  yield* server.serve(
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (inLinuxEngine && request.method === "HEAD" && request.url === "/wsl-ready")
        return HttpServerResponse.empty({
          status: 204,
          headers: { "x-rofoundry-server": identity },
        });
      // The desktop cannot read the server's disk when the server runs in Linux.
      const part = request.method === "GET" && storyPart.exec(request.url);
      if (part) {
        if (request.headers.authorization !== "Bearer " + connection.token)
          return HttpServerResponse.empty({ status: 401 });
        const bytes = yield* stories.read(part[1]!, part[2]!);
        return Option.isSome(bytes)
          ? HttpServerResponse.uint8Array(bytes.value, {
              contentType: part[2]!.endsWith(".json") ? "application/json" : "application/wasm",
            })
          : HttpServerResponse.empty({ status: 404 });
      }
      if (
        request.url !== RPC_PATH ||
        request.method !== "GET" ||
        request.headers.upgrade?.toLowerCase() !== "websocket"
      ) {
        return HttpServerResponse.empty({ status: 404 });
      }
      // Browser sockets can offer a subprotocol without putting credentials in a URL.
      if (request.headers["sec-websocket-protocol"] !== connection.token) {
        return HttpServerResponse.empty({ status: 401 });
      }
      return yield* Effect.interruptible(rpc);
    }),
  );
  return connection;
});
