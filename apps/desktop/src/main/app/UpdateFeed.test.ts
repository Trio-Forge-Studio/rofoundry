import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateFeedUrl } from "@rofoundry/contracts/release";
import { NsisUpdater } from "electron-updater";
import { expect, it, vi } from "vitest";
import { withChangelog } from "../../../scripts/release-notes.ts";
import { configureTrack, startUpdates } from "./Updates.ts";

const canary = "0.5.0-canary.20261217.1";
const installed = "0.5.0-canary.20261217.3";
const feed = new URL(updateFeedUrl).pathname;

function createUpdater(dir: string, version: string) {
  const updater = new NsisUpdater(null, {
    version,
    name: "Rofoundry",
    isPackaged: true,
    userDataPath: dir,
    baseCachePath: dir,
    appUpdateConfigPath: join(dir, "app-update.yml"),
    whenReady: () => Promise.resolve(),
    relaunch: vi.fn(),
    quit: vi.fn(),
    onQuit: vi.fn(),
  });
  updater.logger = null;
  updater.autoDownload = false;
  // The installer is Windows only. On Linux the updater would ask for latest-linux.yml.
  Object.assign(updater, { _testOnlyOptions: { platform: "win32" } });
  return updater;
}

it.each([
  ["0.4.0", "canary", { latest: "0.4.1", canary }, canary, true],
  [installed, "stable", { latest: "0.4.1", canary }, "0.4.1", false],
  [installed, "canary", { latest: "0.4.1", canary }, canary, false],
] as const)("checks %s on %s against %j", async (version, track, feeds, expected, available) => {
  const dir = await mkdtemp(join(tmpdir(), "rofoundry-feed-"));
  const updater = createUpdater(dir, version);
  const requested: string[] = [];
  const fixtures = new Map(
    Object.entries(feeds).map(([channel, tag]) => [
      `${feed}/${channel}.yml`,
      JSON.stringify({ version: tag, path: `Rofoundry-Setup-${tag}-x64.exe`, sha512: "fixture" }),
    ]),
  );
  Object.assign(updater, {
    httpExecutor: {
      request: ({ path }: { path: string }) => {
        const file = path.split("?")[0] ?? path;
        requested.push(file);
        return Promise.resolve(fixtures.get(file));
      },
    },
  });
  updater.setFeedURL({ provider: "generic", url: updateFeedUrl });
  configureTrack(updater, track);
  const result = await updater
    .checkForUpdates()
    .finally(() => rm(dir, { recursive: true, force: true }));
  expect(requested).toEqual([`${feed}/${track === "canary" ? "canary" : "latest"}.yml`]);
  expect(result).toMatchObject({ isUpdateAvailable: available, updateInfo: { version: expected } });
  expect(result?.downloadPromise).toBeFalsy();
});

it("reads the notes of every release after the installed one from the feed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rofoundry-feed-"));
  const updater = createUpdater(dir, installed);
  const note = (version: string) => ({
    version,
    date: "2026-12-30T11:22:30.000Z",
    highlights: { en: [{ label: "Quotes", text: `It's "new": #1, {yes} é` }] },
    more: 2,
  });
  const newest = "0.5.1-canary.20261230.1";
  const feedFile = withChangelog(
    `version: ${newest}\npath: Rofoundry-Setup-${newest}-x64.exe\nsha512: fixture\n`,
    [note(newest), note("0.5.0"), note(installed), note(canary)],
  );
  Object.assign(updater, { httpExecutor: { request: () => Promise.resolve(feedFile) } });
  updater.setFeedURL({ provider: "generic", url: updateFeedUrl });
  const ready = Promise.withResolvers<unknown>();
  const updates = startUpdates(
    {
      currentVersion: updater.currentVersion,
      channel: null,
      allowDowngrade: false,
      checkForUpdates: async () => {
        const result = await updater.checkForUpdates();
        return result && { ...result, downloadPromise: Promise.resolve([]) };
      },
      quitAndInstall: vi.fn(),
    },
    (state) => {
      if (state.status === "ready" || state.status === "failed") ready.resolve(state);
    },
    "canary",
    vi.fn(),
  );
  const state = await ready.promise;
  updates.stop();
  await rm(dir, { recursive: true, force: true });
  expect(state).toMatchObject({ status: "ready", notes: [note(newest), note("0.5.0")] });
});
