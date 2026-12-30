import { freemem } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { copyFile, mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { ResourcePreset } from "@rofoundry/contracts";
import { localBuild, localProbe } from "../art/Blender.ts";
import { receiveBuild } from "../art/Transfer.ts";
import { ModelFile } from "../assets/Script.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { inspectModel } from "../assets/Models.ts";
import { prepare, provision } from "../toolchain/Toolchain.ts";
import { hasOwner } from "../studio/Ownership.ts";
import { createStudio, recoverStudio } from "../studio/Studio.ts";
import { installPlugin, studioPlugin, setOpenPanel } from "../studio/Plugin.ts";
import { snapshot } from "../resources/Processes.ts";
import { applyPreset } from "../resources/Workload.ts";
import { workingSets } from "../threads/StudioHost.ts";
import { applyFiles, isFile, mirrorProject } from "./Mirror.ts";
import type { HostRequest } from "./Channel.ts";
import { WslError } from "./Setup.ts";
import { openUrl } from "../account/Browser.ts";

type Session = Awaited<ReturnType<typeof createStudio>> & { roots: ReadonlyArray<string> };
const failure = (message: string) => new WslError({ message });
const inspectionInput = Schema.decodeUnknownSync(Schema.Tuple([ModelFile]), {
  onExcessProperty: "error",
});

export async function windowsHost(home: string, root: string, desktopHome: string) {
  const pluginSource = join(root, "apps/studio-plugin/Companion.lua");
  const template = join(root, "packages/game-template/template");
  const sessions = new Map<string, Session>();
  const renders = new Map<string, AbortController>();
  const pending = new Set<Promise<unknown>>();
  await mkdir(home, { recursive: true });
  if (await hasOwner(home)) {
    const { env } = await Effect.runPromise(provision(desktopHome));
    await recoverStudio(home, env);
  }
  const transferRoot = await mkdtemp(join(home, "blender-transfer-"));
  async function render<T>(id: string, run: (signal: AbortSignal) => Promise<T>) {
    const controller = new AbortController();
    renders.set(id, controller);
    try {
      return await run(controller.signal);
    } finally {
      renders.delete(id);
    }
  }
  async function handle({ id, method, thread, session, args }: HostRequest) {
    switch (method) {
      case "cancelBlender":
        if (typeof args[0] === "string") renders.get(args[0])?.abort();
        return undefined;
      case "artBuild":
        return render(id, (signal) =>
          receiveBuild(transferRoot, args[0], signal, { build: localBuild, probe: localProbe }),
        );
      case "inspectModel": {
        const [file] = inspectionInput(args);
        return render(id, (signal) => inspectModel(file, signal));
      }
      case "browse":
        return typeof args[0] === "string" && openUrl(args[0]);
      case "plugin":
        return studioPlugin(home, pluginSource, process.env);
      case "repair":
        return installPlugin(pluginSource, process.env);
      case "panel":
        return setOpenPanel(home, args[0] === true);
      case "resources":
        return snapshot();
      case "preset":
        return Effect.runPromise(applyPreset(Schema.decodeUnknownSync(ResourcePreset)(args[0])));
      case "state": {
        const sizes = await workingSets([...sessions.values()].map((s) => s.studio.pid)).catch(
          () => new Map<number, number>(),
        );
        return {
          available: freemem(),
          sessions: [...sessions.values()].map((s) => ({
            session: s.sessionId,
            exited: s.exited(),
            stalled: s.unresponsive(),
            memory: sizes.get(s.studio.pid) ?? 0,
          })),
        };
      }
    }
    if (!thread) throw failure("Missing Studio thread.");
    const worktree = join(home, "worktrees", thread);
    const mirror = join(worktree, "mirror");
    const current = sessions.get(thread);
    if (method === "open") {
      if (current) throw failure("This thread already owns a Studio.");
      const { project, roots } = mirrorProject(args[0]);
      await mkdir(worktree, { recursive: true });
      await Promise.all(
        ["package.json", "bun.lock", "bunfig.toml"].map((file) =>
          copyFile(join(template, file), join(worktree, file)),
        ),
      );
      await writeFile(
        join(worktree, "rbx-forge.config.json"),
        JSON.stringify({ projectType: "luau" }),
      );
      await writeFile(join(worktree, "default.project.json"), project);
      await rm(mirror, { recursive: true, force: true });
      // An empty folder sends no files, but Rojo still needs it to exist.
      await Promise.all(
        roots
          .filter((path) => !isFile(path))
          .map((path) => mkdir(join(mirror, path), { recursive: true })),
      );
      await applyFiles(mirror, roots, args[1]);
      await promisify(execFile)("git", ["init", "--quiet"], { cwd: worktree, windowsHide: true });
      const { env } = await Effect.runPromise(prepare(desktopHome, worktree));
      const opened = await createStudio({
        threadId: thread,
        dataDirectory: home,
        env,
        worktree,
        pluginSource,
        desktop: process.env.ROFOUNDRY_STUDIO_HIDDEN === "1" ? "hidden" : "user",
      });
      sessions.set(thread, { ...opened, roots });
      const { threadId, sessionId, forgePid, studio, rojo, rojoSessionId, companionVersion } =
        opened;
      return { threadId, sessionId, forgePid, studio, rojo, rojoSessionId, companionVersion };
    }
    if (method === "forget") {
      if (current) throw failure("Close this thread's Studio first.");
      await rm(worktree, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      return undefined;
    }
    if (!current || session !== current.sessionId) throw failure("Studio ownership changed.");
    switch (method) {
      case "close":
        await current.close();
        sessions.delete(thread);
        return undefined;
      case "sync":
        return applyFiles(mirror, current.roots, args[0]);
      default: {
        return Reflect.apply(current[method], current, args);
      }
    }
  }
  return {
    transferRoot,
    handle(request: HostRequest) {
      const task = handle(request);
      pending.add(task);
      const settled = () => pending.delete(task);
      void task.then(settled, settled);
      return task;
    },
    async close() {
      for (const controller of renders.values()) controller.abort();
      await Promise.allSettled(pending);
      await rm(transferRoot, { recursive: true, force: true, maxRetries: 3 });
      await Promise.all([...sessions.values()].map((s) => s.close()));
    },
  };
}
