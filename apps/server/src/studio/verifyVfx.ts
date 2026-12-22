import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { decodeVfx, exampleVfx, ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { vfxSheet } from "../assets/VfxSheet.ts";
import { build } from "../mcp/Build.ts";
import type { ToolResult } from "../mcp/Gateway.ts";
import * as Database from "../persistence/Database.ts";
import { projects, threads } from "../persistence/schema.ts";
import * as StudioHost from "../threads/StudioHost.ts";
import * as Threads from "../threads/Threads.ts";
import { hasOwner } from "./Ownership.ts";

// Plays effects in a real Studio from the preview's camera and saves both sheets side by side.
// Usage: node apps/server/src/studio/verifyVfx.ts <output folder> [folder of .vfx.json files]
const [output = "", source] = process.argv.slice(2);
assert(output, "Pass an output folder outside the repository.");
const home = await realpath(await mkdtemp(join(tmpdir(), "rofoundry-vfx-")));
const threadId = ThreadId.make(randomUUID());
const projectId = ProjectId.make(randomUUID());
const folder = join(home, "worktrees", threadId);
const workspace = { threadId, projectId, folder };
const lead = 0.5;

const effects = source
  ? await Promise.all(
      (await readdir(source))
        .filter((file) => file.endsWith(".vfx.json"))
        .map(async (file) => ({
          slug: file.slice(0, -".vfx.json".length),
          effect: decodeVfx(await readFile(join(source, file), "utf8")),
        })),
    )
  : [{ slug: "binary-star", effect: exampleVfx }];

async function add({ slug, effect }: (typeof effects)[number]) {
  const { png, camera } = await vfxSheet(effect);
  const scenario = `format = 1
summary = "Play ${slug} from the preview's camera."

[[step]]
id = "ready"
timeout = 25
wait_for = [{ client = 'game.Players.LocalPlayer.Character ~= nil' }]

[[step]]
id = "play"
arrange = { client = '''
local lighting = game:GetService("Lighting")
lighting.ClockTime = 0
lighting.Ambient = Color3.new()
local origin = Vector3.new(0, 200, 0)
local camera = workspace.CurrentCamera
camera.CameraType = Enum.CameraType.Scriptable
camera.FieldOfView = ${camera.fieldOfView}
camera.CFrame = CFrame.lookAt(origin + Vector3.new(${camera.from.join()}), origin + Vector3.new(${camera.at.join()}))
for _, gui in game.Players.LocalPlayer.PlayerGui:GetChildren() do
  if gui:IsA("ScreenGui") then gui.Enabled = false end
end
local vfx = require(game.ReplicatedStorage.TS.vfx)
task.delay(${lead}, function() vfx.playVfx("${slug}", origin) end)
''' }

[[step]]
id = "take"
film = { seconds = ${Math.ceil(effect.duration + lead)} }
`;
  await Promise.all([
    writeFile(join(output, `${slug}-preview.png`), png),
    writeFile(join(folder, "vfx", `${slug}.vfx.json`), JSON.stringify(effect)),
    writeFile(join(folder, "scenarios", `${slug}.toml`), scenario),
  ]);
}

const verify = Effect.gen(function* () {
  const db = yield* Database.Database;
  const createdAt = new Date().toISOString();
  const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: folder, encoding: "utf8" });
  yield* db.insert(projects).values({ id: projectId, name: "Vfx", folder: home, createdAt });
  yield* db.insert(threads).values({
    id: threadId,
    projectId,
    folder,
    branch: "probe",
    baseCommit: baseCommit.trim(),
    title: "Vfx",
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
  for (const item of effects) {
    const { slug } = item;
    // Studio is already open, so Rojo has to sync the file live.
    yield* Effect.promise(() => add(item));
    const result: ToolResult = yield* test.run(workspace, { scenario: slug });
    const { structuredContent, images } = result;
    const { verdict, reasons, filmSheetMs } = structuredContent;
    console.log(slug, verdict, JSON.stringify(reasons), "frames at", filmSheetMs);
    const sheet = images?.at(-1);
    if (sheet)
      yield* Effect.promise(() =>
        writeFile(join(output, `${slug}-game.png`), Buffer.from(sheet.data, "base64")),
      );
    assert.equal(verdict, "PASS");
  }
  yield* host.release(workspace.threadId);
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
  git(...author, "commit", "--no-gpg-sign", "-m", "Create effect fixture");
  await Effect.runPromise(
    verify.pipe(
      Effect.scoped,
      Effect.provide(
        Database.layer({ filename: ":memory:", migrationsFolder: resolve("apps/server/drizzle") }),
      ),
    ),
  );
} finally {
  if (await hasOwner(home)) console.error("Retained Studio ownership record in", home);
  else await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
