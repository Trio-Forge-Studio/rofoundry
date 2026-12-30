import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { build } from "../mcp/Build.ts";
import type { ToolResult } from "../mcp/Gateway.ts";
import * as Database from "../persistence/Database.ts";
import { projects, threads } from "../persistence/schema.ts";
import * as StudioHost from "../threads/StudioHost.ts";
import * as Threads from "../threads/Threads.ts";
import { hasOwner } from "./Ownership.ts";

export type Take = {
  readonly slug: string;
  /** What the tool showed the agent. */
  readonly preview: Buffer;
  /** Where the game reads the document, relative to the game. */
  readonly file: string;
  readonly scenario: string;
  readonly syncCheck?: string;
  readonly fixtures?: Readonly<Record<string, string>>;
} & ({ readonly document: unknown } | { readonly bytes: Buffer });

/** Plays documents in a temporary game in a real Studio, and saves the preview and the film of each. */
export async function verifyInGame(output: string, takes: readonly Take[]) {
  assert(output, "Pass an output folder outside the repository.");
  const home = await realpath(await mkdtemp(join(tmpdir(), "rofoundry-verify-")));
  const threadId = ThreadId.make(randomUUID());
  const projectId = ProjectId.make(randomUUID());
  const folder = join(home, "worktrees", threadId);
  const workspace = { threadId, projectId, folder };

  const verify = Effect.gen(function* () {
    const db = yield* Database.Database;
    const createdAt = new Date().toISOString();
    const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: folder,
      encoding: "utf8",
    });
    yield* db.insert(projects).values({ id: projectId, name: "Verify", folder: home, createdAt });
    yield* db.insert(threads).values({
      id: threadId,
      projectId,
      folder,
      branch: "probe",
      baseCommit: baseCommit.trim(),
      title: "Verify",
      createdAt,
    });
    const host = yield* StudioHost.make(home, {
      desktop: "hidden",
      pluginSource: resolve("apps/studio-plugin/Companion.lua"),
      canLaunch: yield* Threads.launchGuard,
    });
    const compiled = yield* build(home, folder);
    assert(!compiled.isError, JSON.stringify(compiled.structuredContent));
    yield* host.startCompiler(workspace);
    const session = yield* host.acquire(workspace);
    console.log("Studio ready", session.studio.pid);
    const test = host.tools.find((tool) => tool.name === "playtest");
    assert(test);
    const failed: string[] = [];
    for (const take of takes) {
      const { slug, preview, file, scenario, syncCheck, fixtures } = take;
      // Studio is already open, so Rojo has to sync the file live.
      yield* Effect.promise(() =>
        Promise.all([
          writeFile(join(output, `${slug}-preview.png`), preview),
          writeFile(
            join(folder, file),
            "bytes" in take ? take.bytes : JSON.stringify(take.document),
          ),
          writeFile(join(folder, "scenarios", `${slug}.toml`), scenario),
          ...Object.entries(fixtures ?? {}).map(([path, text]) =>
            writeFile(join(folder, path), text),
          ),
        ]),
      );
      if (syncCheck) {
        const { output: synced } = yield* Effect.promise(() => session.run(syncCheck));
        assert.equal(synced, "true", `Rojo did not sync ${file} as expected.`);
      }
      const result: ToolResult = yield* test.run(workspace, { scenario: slug });
      const { structuredContent, images } = result;
      const { verdict, reasons, filmSheetMs, film, round } = structuredContent;
      console.log(slug, verdict, JSON.stringify(reasons), "frames at", filmSheetMs);
      yield* Effect.promise(() =>
        writeFile(join(output, `${slug}-studio.json`), JSON.stringify(structuredContent, null, 2)),
      );
      const sheet = images?.at(-1);
      if (sheet)
        yield* Effect.promise(() =>
          writeFile(join(output, `${slug}-game.png`), Buffer.from(sheet.data, "base64")),
        );
      if (film && typeof round === "string")
        yield* Effect.promise(() =>
          copyFile(join(home, "playtests", round, "take.mp4"), join(output, `${slug}-game.mp4`)),
        );
      if (verdict !== "PASS") failed.push(`${slug}: ${JSON.stringify(verdict)}`);
    }
    yield* host.release(workspace.threadId);
    assert.deepEqual(failed, [], "Studio playback verification failed.");
  });

  try {
    await mkdir(output, { recursive: true });
    await cp("packages/game-template/template", folder, {
      recursive: true,
      filter: (path) =>
        !["node_modules", ".forge", "out", "include", ".git"].includes(basename(path)),
    });
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: folder, windowsHide: true, stdio: "pipe" });
    git("init", "--quiet", "-b", "probe");
    git("add", "--all");
    const author = ["-c", "user.name=Rofoundry", "-c", "user.email=rofoundry@localhost"];
    git(...author, "commit", "--no-gpg-sign", "-m", "Create fixture");
    await Effect.runPromise(
      verify.pipe(
        Effect.scoped,
        Effect.provide(
          Database.layer({
            filename: ":memory:",
            migrationsFolder: resolve("apps/server/drizzle"),
          }),
        ),
      ),
    );
  } finally {
    if (await hasOwner(home)) console.error("Retained Studio ownership record in", home);
    else await rm(home, { recursive: true, force: true, maxRetries: 3 });
  }
}
