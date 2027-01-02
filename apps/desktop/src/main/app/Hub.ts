import * as NodePath from "node:path";
import * as NodeFS from "node:fs/promises";
import {
  AssetUploadInput,
  ApiKeySettings,
  ElevenLabsConnection,
  GameConnection,
  ProjectId,
  PublishInput,
  type AssetUploadResult,
  type GameConnectionResult,
  type PublishResult,
} from "@rofoundry/contracts/ipc";
import {
  confirmation,
  confirmUpload,
  holdOpen,
  uploadAssetWithProjectKey,
  publishWithProjectKey,
} from "../publishing/Approval.ts";
import { handle as handleGame } from "../publishing/GameConnections.ts";
import { readCreator } from "../publishing/Keys.ts";
import * as Deferred from "effect/Deferred";
import * as Engines from "./Engines.ts";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import { isUpdateTrack } from "../../shared/updates.ts";
import type { DesktopBootstrap } from "../../shared/bootstrap.ts";
import {
  SYSTEM_LANGUAGES,
  UPDATE_STATE,
  CHECK_UPDATE,
  SET_UPDATE_TRACK,
  RESTART_UPDATE,
  LIST_WSL,
  SWITCH_ENGINE,
  BOOTSTRAP,
  REVEAL_FOLDER,
  CHOOSE_FOLDER,
  CHOOSE_ATTACHED_FOLDERS,
  ACCEPT_PUBLICATION,
  ACCEPT_ASSET_UPLOAD,
  ASSET_CREATOR,
  API_KEY_SETTINGS,
  CONNECT_GAME,
  CONNECT_ELEVENLABS,
  SET_BADGE,
  SET_CAPTION_COLOR,
} from "../../shared/channels.ts";
import { DesktopUpdates } from "../electron/DesktopUpdates.ts";
import { ElectronApp } from "../electron/ElectronApp.ts";
import { MainWindow, captionOverlay } from "../electron/MainWindow.ts";
import { serveStoriesFrom } from "../electron/StoryProtocol.ts";
import { AppPaths } from "./AppPaths.ts";
import * as Backend from "./Backend.ts";
import { settings as apiKeySettings } from "./GenerationKeys.ts";
import { makeConnection } from "./ElevenLabs.ts";
import * as Headless from "./Headless.ts";
import * as Smoke from "./Smoke.ts";

const Badge = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  image: Schema.NullOr(Schema.String.check(Schema.isStartingWith("data:image/png;base64,"))),
  attention: Schema.Boolean,
});

const run = (
  ready: Effect.Effect<Backend.Server, Backend.ServerError>,
  distro: string | null,
  engineError: string | null,
) =>
  Effect.gen(function* () {
    const next = yield* Deferred.make<string | null>();
    const app = yield* ElectronApp;
    const mainWindow = yield* MainWindow;
    const paths = yield* AppPaths;
    const elevenLabs = yield* Effect.acquireRelease(
      Effect.sync(() => makeConnection(paths.dataDirectory)),
      (connection) => Effect.promise(connection.cancel),
    );
    const smoke = yield* Config.option(Config.NonEmptyString("ROFOUNDRY_SMOKE_DIR"));
    const splash = yield* Effect.acquireRelease(
      Latch.make(Option.isNone(smoke)),
      (gate) => gate.open,
    );
    const runWithContext = Effect.runPromiseWith(yield* Effect.context());
    const updates = yield* DesktopUpdates;
    let uploads = 0;
    const trackUpload = <A>(action: Effect.Effect<A>) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          uploads++;
        }),
        () => action,
        () =>
          Effect.sync(() => {
            uploads--;
          }),
      );
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        serveStoriesFrom(() => runWithContext(Effect.map(ready, ({ connection }) => connection))),
      ),
      () => Effect.sync(() => serveStoriesFrom(undefined)),
    );
    const bootstrap = Effect.map(ready, ({ connection }): DesktopBootstrap => ({
      connection,
      distro,
      engineError,
      appVersion: app.version,
    }));

    const systemLanguages = (event: Electron.IpcMainEvent) => {
      event.returnValue =
        mainWindow.isTrustedSender(event) && Option.isNone(smoke)
          ? Electron.app.getPreferredSystemLanguages()
          : ["en-US"];
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        Electron.ipcMain.on(SYSTEM_LANGUAGES, systemLanguages);
        Electron.ipcMain.handle(UPDATE_STATE, (event) => {
          if (mainWindow.isTrustedSender(event)) mainWindow.sendUpdate(updates.snapshot());
        });
        Electron.ipcMain.handle(
          SET_UPDATE_TRACK,
          (event, track: unknown) =>
            mainWindow.isTrustedSender(event) && isUpdateTrack(track) && updates.setTrack(track),
        );
        Electron.ipcMain.handle(CHECK_UPDATE, (event) => {
          if (mainWindow.isTrustedSender(event)) updates.check();
        });
        Electron.ipcMain.handle(RESTART_UPDATE, async (event) => {
          if (!mainWindow.isTrustedSender(event)) return;
          const owner = Electron.BrowserWindow.fromWebContents(event.sender);
          if (!owner) return;
          const action = updates.requestRestart(uploads);
          // The page shows an error once the server stops, so the window closes first. Closing it
          // stops the server, and the installer starts after that.
          if (action === "restart") owner.close();
          if (action === "uploading") {
            await Electron.dialog.showMessageBox(owner, {
              type: "info",
              message: "Rofoundry can't restart yet.",
              detail: "Wait for the upload to finish, then try again.",
            });
          }
        });
        Electron.ipcMain.handle(LIST_WSL, (event) => {
          if (!mainWindow.isTrustedSender(event)) return [];
          return runWithContext(Engines.distributions.pipe(Effect.orElseSucceed(() => [])));
        });
        Electron.ipcMain.handle(SWITCH_ENGINE, (event, target: unknown) => {
          if (!mainWindow.isTrustedSender(event) || uploads > 0 || elevenLabs.busy()) return false;
          return runWithContext(
            Effect.gen(function* () {
              if (target !== null) {
                const names = yield* Engines.distributions.pipe(
                  Effect.orElseSucceed(() => Array<string>()),
                );
                if (typeof target !== "string" || !names.includes(target)) return false;
              }
              if (uploads || elevenLabs.busy()) return false;
              return yield* Deferred.succeed(next, target);
            }),
          );
        });
        Electron.ipcMain.handle(BOOTSTRAP, (event) => {
          if (!mainWindow.isTrustedSender(event)) return undefined;
          return runWithContext(
            Effect.andThen(splash.await, bootstrap).pipe(Effect.withSpan("Desktop.bootstrap")),
          );
        });
        Electron.ipcMain.handle(
          ACCEPT_PUBLICATION,
          (event, input: unknown): PublishResult | Promise<PublishResult> => {
            const owner = Electron.BrowserWindow.fromWebContents(event.sender);
            if (!mainWindow.isTrustedSender(event) || !owner || !Schema.is(PublishInput)(input)) {
              return {
                ok: false,
                message: "Check the publication target, universe and place IDs.",
              };
            }
            return runWithContext(
              Effect.flatMap(ready, ({ publish }) =>
                trackUpload(
                  confirmUpload(
                    owner,
                    () => Electron.dialog.showMessageBox(owner, confirmation(input)),
                    "Publication cancelled.",
                    publishWithProjectKey(
                      paths.dataDirectory,
                      input,
                      publish,
                      Effect.sync(() =>
                        Electron.dialog.showErrorBox(
                          "Published to " + input.target,
                          "The upload succeeded but the key could not be saved. Re-enter it for your next upload.",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        );
        Electron.ipcMain.handle(
          ACCEPT_ASSET_UPLOAD,
          (event, input: unknown): AssetUploadResult | Promise<AssetUploadResult> => {
            if (!mainWindow.isTrustedSender(event))
              return { ok: false, message: "Open the asset library to approve an upload." };
            const owner = Electron.BrowserWindow.fromWebContents(event.sender);
            const request = Schema.decodeUnknownOption(AssetUploadInput)(input);
            if (!owner || Option.isNone(request)) {
              return {
                ok: false,
                message: "Check the asset version, Roblox creator ID and Open Cloud key.",
              };
            }
            return runWithContext(
              Effect.flatMap(ready, ({ uploadAsset }) =>
                trackUpload(
                  holdOpen(
                    owner,
                    uploadAssetWithProjectKey(
                      paths.dataDirectory,
                      request.value,
                      uploadAsset,
                      Effect.sync(() =>
                        Electron.dialog.showErrorBox(
                          "Asset uploaded to Roblox",
                          "The upload succeeded but the key could not be saved. Re-enter it for your next upload.",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        );
        Electron.ipcMain.handle(ASSET_CREATOR, (event, projectId: unknown) =>
          mainWindow.isTrustedSender(event) && Schema.is(ProjectId)(projectId)
            ? runWithContext(readCreator({ dataDirectory: paths.dataDirectory, projectId }))
            : null,
        );
        Electron.ipcMain.handle(API_KEY_SETTINGS, (event, input: unknown) => {
          if (!mainWindow.isTrustedSender(event) || !Schema.is(ApiKeySettings)(input))
            return { ok: false };
          if (input.change?.provider === "elevenlabs" && elevenLabs.busy()) return { ok: false };
          return runWithContext(apiKeySettings(paths.dataDirectory, input));
        });
        Electron.ipcMain.handle(
          CONNECT_GAME,
          (
            event,
            input: unknown,
          ): GameConnectionResult | null | Promise<GameConnectionResult | null> =>
            mainWindow.isTrustedSender(event) && Schema.is(GameConnection)(input)
              ? runWithContext(handleGame(paths.dataDirectory, input))
              : { ok: false, reason: "invalid" },
        );
        Electron.ipcMain.handle(CONNECT_ELEVENLABS, (event, input: unknown) => {
          if (!mainWindow.isTrustedSender(event) || !Schema.is(ElevenLabsConnection)(input))
            return { ok: false, message: "Invalid ElevenLabs connection request." };
          return elevenLabs.handle(input);
        });
        Electron.ipcMain.handle(SET_BADGE, (event, input: unknown) => {
          if (!mainWindow.isTrustedSender(event) || !Schema.is(Badge)(input)) return;
          const window = Electron.BrowserWindow.fromWebContents(event.sender);
          if (!window) return;
          const { count, image, attention } = input;
          if (process.platform === "win32") {
            window.setOverlayIcon(
              count > 0 && image ? Electron.nativeImage.createFromDataURL(image) : null,
              `${count} unread agent alert${count === 1 ? "" : "s"}`,
            );
          } else Electron.app.setBadgeCount(count);
          if (attention || count === 0) window.flashFrame(count > 0);
        });
        Electron.ipcMain.handle(SET_CAPTION_COLOR, (event, color: unknown) => {
          if (
            process.platform !== "win32" ||
            !mainWindow.isTrustedSender(event) ||
            typeof color !== "string" ||
            !/^#[0-9a-f]{6}$/i.test(color)
          )
            return;
          Electron.BrowserWindow.fromWebContents(event.sender)?.setTitleBarOverlay(
            captionOverlay(color),
          );
        });
        Electron.ipcMain.handle(REVEAL_FOLDER, async (event, path: unknown) => {
          if (
            !mainWindow.isTrustedSender(event) ||
            typeof path !== "string" ||
            !NodePath.isAbsolute(path)
          )
            return false;
          const info = await NodeFS.stat(path).catch(() => undefined);
          return !!info?.isDirectory() && !(await Electron.shell.openPath(path));
        });
        Electron.ipcMain.handle(CHOOSE_FOLDER, async (event) => {
          if (!mainWindow.isTrustedSender(event)) return undefined;
          const owner = Electron.BrowserWindow.fromWebContents(event.sender);
          if (!owner) return undefined;
          const result = await Electron.dialog.showOpenDialog(owner, {
            properties: ["openDirectory", "createDirectory"],
          });
          return result.canceled ? undefined : result.filePaths[0];
        });
        Electron.ipcMain.handle(CHOOSE_ATTACHED_FOLDERS, async (event) => {
          if (!mainWindow.isTrustedSender(event)) return [];
          const owner = Electron.BrowserWindow.fromWebContents(event.sender);
          if (!owner) return [];
          const result = await Electron.dialog.showOpenDialog(owner, {
            properties: ["openDirectory", "multiSelections"],
          });
          return result.canceled ? [] : result.filePaths;
        });
      }),
      () =>
        Effect.sync(() => {
          Electron.ipcMain.off(SYSTEM_LANGUAGES, systemLanguages);
          Electron.ipcMain.removeHandler(UPDATE_STATE);
          Electron.ipcMain.removeHandler(SET_UPDATE_TRACK);
          Electron.ipcMain.removeHandler(CHECK_UPDATE);
          Electron.ipcMain.removeHandler(RESTART_UPDATE);
          Electron.ipcMain.removeHandler(LIST_WSL);
          Electron.ipcMain.removeHandler(SWITCH_ENGINE);
          Electron.ipcMain.removeHandler(BOOTSTRAP);
          Electron.ipcMain.removeHandler(ACCEPT_PUBLICATION);
          Electron.ipcMain.removeHandler(ACCEPT_ASSET_UPLOAD);
          Electron.ipcMain.removeHandler(ASSET_CREATOR);
          Electron.ipcMain.removeHandler(API_KEY_SETTINGS);
          Electron.ipcMain.removeHandler(CONNECT_GAME);
          Electron.ipcMain.removeHandler(CONNECT_ELEVENLABS);
          Electron.ipcMain.removeHandler(SET_BADGE);
          Electron.ipcMain.removeHandler(SET_CAPTION_COLOR);
          Electron.ipcMain.removeHandler(REVEAL_FOLDER);
          Electron.ipcMain.removeHandler(CHOOSE_FOLDER);
          Electron.ipcMain.removeHandler(CHOOSE_ATTACHED_FOLDERS);
        }),
    );

    const headless = yield* Headless.windowSize(
      yield* Config.option(Config.NonEmptyString("ROFOUNDRY_HEADLESS")),
      Electron.app.isPackaged,
    );
    const mode = Option.isSome(headless)
      ? { offscreen: headless.value }
      : Option.isSome(smoke) && !process.argv.includes("--headed")
        ? { offscreen: { width: 1280, height: 800 } }
        : "visible";
    const window = yield* Effect.uninterruptible(mainWindow.open(mode));
    if (Option.isSome(smoke)) {
      yield* Smoke.checkSplash(window, smoke.value);
      yield* splash.open;
      const server = yield* ready;
      const target = process.env.ROFOUNDRY_SMOKE_WSL;
      if (target && !distro && !engineError) {
        yield* Smoke.selectEngine(window, target);
        return yield* Deferred.await(next);
      }
      return yield* Smoke.run(window, smoke.value, server);
    }
    return yield* Deferred.await(next);
  });

const workspace = Effect.gen(function* () {
  const settings = yield* Engines.preferences;
  let distro = settings.saved;
  let error: string | null = null;
  while (true) {
    const next = yield* Backend.supervise((ready) => run(ready, distro, error), distro).pipe(
      // Only a choice made in the window is saved. A failed start falls back for this run alone.
      Effect.tap((chosen) => (chosen === undefined ? Effect.void : settings.write(chosen))),
      Effect.catchTag("ServerError", (cause) => {
        if (!distro) return Effect.fail(cause);
        error = "Could not open " + distro + ". " + cause.reason + " Using Windows.";
        return Effect.succeed(null);
      }),
    );
    if (next === undefined) return;
    if (next !== null || distro === null) error = null;
    distro = next;
  }
});

export const program = Effect.gen(function* () {
  const app = yield* ElectronApp;
  const mainWindow = yield* MainWindow;
  yield* app.onSecondInstance(mainWindow.focus);
  const updates = yield* DesktopUpdates;
  yield* workspace.pipe(Effect.raceFirst(app.allWindowsClosed));
  updates.afterShutdown();
}).pipe(Effect.scoped);
