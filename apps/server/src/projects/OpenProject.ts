import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as Path from "node:path";
import { lstat, realpath, readFile, writeFile, statfs } from "node:fs/promises";
import { ProjectError, ProjectId, type Project } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { and, eq } from "drizzle-orm";
import { Database } from "../persistence/Database.ts";
import { projects } from "../persistence/schema.ts";
import { ProjectStore } from "./ProjectStore.ts";
import { inLinuxEngine } from "../wsl/Channel.ts";

const execute = promisify(execFile);
const missing = () => new ProjectError({ field: "folder", reason: "Choose an existing folder." });
const different = () =>
  new ProjectError({ field: "different", reason: "This folder belongs to a different project." });
const repository = () =>
  new ProjectError({
    field: "repository",
    reason: "Choose a committed Rofoundry game repository.",
  });
async function checkRepository(folder: string) {
  if (
    inLinuxEngine &&
    (/^\/mnt\/[a-z](?:\/|$)/i.test(folder) || (await statfs(folder)).type === 0x01021997)
  )
    throw repository();
  if (!(await lstat(Path.join(folder, ".git"))).isDirectory()) throw repository();
  const files = await Promise.all(
    ["package.json", "default.project.json", "rbx-forge.config.ts"].map((file) =>
      lstat(Path.join(folder, file)),
    ),
  );
  if (files.some((file) => !file.isFile())) throw repository();
  const { stdout } = await execute("git", ["rev-parse", "--show-toplevel", "HEAD^{commit}"], {
    cwd: folder,
    windowsHide: true,
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
  });
  if (Path.relative(stdout.split(/\r?\n/)[0] ?? "", folder)) throw repository();
}
async function matches(marker: string, id: ProjectId) {
  const file = await lstat(marker);
  return file.isFile() && file.size <= 64 && (await readFile(marker, "utf8")) === id;
}
export const available = (project: Project) =>
  Effect.promise(async () => {
    const info = await lstat(project.folder).catch(() => undefined);
    if (!info?.isDirectory()) return false;
    const git = Path.join(project.folder, ".git");
    if (!(await lstat(git).catch(() => undefined))?.isDirectory()) return false;
    const marker = Path.join(git, "rofoundry-id");
    try {
      return await matches(marker, project.id);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) return false;
    }
    // Older games get a marker only at their registered path, before a future move.
    try {
      await checkRepository(project.folder);
      await writeFile(marker, project.id, { flag: "wx" });
      return true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST")
        return matches(marker, project.id).catch(() => false);
      return false;
    }
  });
export const openFolder = Effect.fn("Projects.openFolder")(function* (input: {
  folder: string;
  replace?: ProjectId;
}) {
  const store = yield* ProjectStore;
  if (!Path.isAbsolute(input.folder)) return yield* missing();
  const folder = yield* Effect.tryPromise({ try: () => realpath(input.folder), catch: missing });
  const games = yield* store.list;
  const previous = games.find((game) => game.id === input.replace);
  const known = games.find((game) => !Path.relative(folder, game.folder));
  if (known && (!input.replace || known.id === input.replace) && (yield* available(known)))
    return known;
  if (known || (input.replace && (!previous || (yield* available(previous)))))
    return yield* different();
  const marker = Path.join(folder, ".git", "rofoundry-id");
  const owner = yield* Effect.tryPromise({
    try: async () => {
      await checkRepository(folder);
      const info = await lstat(marker).catch(() => undefined);
      if (!info) return undefined;
      if (!info.isFile() || info.size > 64) throw repository();
      const value = await readFile(marker, "utf8");
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value))
        throw repository();
      return ProjectId.make(value);
    },
    catch: repository,
  });
  if (previous) {
    if (previous.id !== owner) return yield* different();
    const db = yield* Database;
    const [saved] = yield* db
      .update(projects)
      .set({ folder })
      .where(and(eq(projects.id, previous.id), eq(projects.folder, previous.folder)))
      .returning({ id: projects.id })
      .pipe(Effect.mapError(different));
    if (!saved) return yield* different();
    return { ...previous, folder };
  }
  if (games.some((game) => game.id === owner)) return yield* different();
  const id = owner ?? ProjectId.make(randomUUID());
  if (!owner)
    yield* Effect.tryPromise({
      try: () => writeFile(marker, id, { flag: "wx" }),
      catch: () =>
        new ProjectError({
          reason: "Could not register this game. Check write access to its Git folder.",
        }),
    });
  const project: Project = {
    id,
    name: Path.basename(folder),
    folder,
    icon: { kind: "automatic" },
    defaultModel: null,
    defaultProvider: null,
    defaultEffort: null,
    game: null,
    paused: false,
    createdAt: new Date().toISOString(),
  };
  yield* store.register(project);
  return project;
});
