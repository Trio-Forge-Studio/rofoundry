import { lstat, realpath, rename, rm } from "node:fs/promises";
import * as Path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type Project, type ProjectId, ThreadError, type ThreadId } from "@rofoundry/contracts";
import type { ProjectDeleted } from "@rofoundry/contracts/ipc";
import { eq, inArray } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Database } from "../persistence/Database.ts";
import {
  archivedArtwork,
  archivedPresets,
  projects,
  publications,
  queuedMessages,
  threads,
  turns,
} from "../persistence/schema.ts";
import { removeEvidence } from "../playtest/Evidence.ts";
import { artifact } from "../publishing/Publisher.ts";
import { problem } from "../threads/Conversation.ts";
import { host, inLinuxEngine } from "../wsl/Channel.ts";
import { available } from "./OpenProject.ts";

const isUuid = Schema.is(Schema.String.check(Schema.isUUID()));
const io = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      cause instanceof ThreadError
        ? cause
        : problem("Could not delete all of the project's files. Try again."),
  });

const erase = (path: string) =>
  rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

const contains = (folder: string, other: string) => {
  const path = Path.relative(folder, other);
  return path !== ".." && !path.startsWith(".." + Path.sep) && !Path.isAbsolute(path);
};

/** Refuses to delete a project whose folder also holds another project or the hub's own data. */
export const checkSeparate = Effect.fn("Projects.checkSeparate")(function* (
  dataDirectory: string,
  project: Project,
  all: ReadonlyArray<Project>,
) {
  const nested = all.find(
    ({ id, folder }) => id !== project.id && contains(project.folder, folder),
  );
  if (nested) return yield* problem(`This folder also contains the project ${nested.name}.`);
  if (contains(project.folder, dataDirectory))
    return yield* problem("This folder also contains Rofoundry's own data.");
  return yield* Effect.void;
});

interface Move {
  readonly from: string;
  readonly to: string;
  /** What the user reads when a program holds the folder. */
  readonly label: string;
}
/** The name keeps the project's ID, so a deletion that was cut short finds the folder again. */
const parkAt = (folder: string, id: string, label = folder): Move => ({
  from: folder,
  label,
  to: Path.join(Path.dirname(folder), ".rofoundry-deleted-" + id),
});

/** Windows refuses to rename a folder while a program uses a file in it. */
async function move({ from, to, label }: Move, retries = 10): Promise<void> {
  try {
    await rename(from, to);
  } catch {
    if (!retries)
      throw problem(`A program is using ${label}. Close it, then delete the project again.`);
    await delay(200);
    await move({ from, to, label }, retries - 1);
  }
}

/** Moves every folder aside, or none: a folder in use must not leave half a project. */
async function park([next, ...rest]: readonly Move[]): Promise<void> {
  if (!next) return;
  if (!(await lstat(next.from).catch(() => undefined))) {
    await park(rest);
    return;
  }
  // Left by an earlier deletion of a project that was restored since.
  await erase(next.to);
  await move(next);
  try {
    await park(rest);
  } catch (error) {
    await rename(next.to, next.from);
    throw error;
  }
}

/** The desktop holds the project's encrypted API keys. */
function forgetKeys(projectId: ProjectId) {
  if (process.connected)
    process.send?.({ type: "project-deleted", projectId } satisfies ProjectDeleted);
}

/**
 * Deletes the project's folder, its worktrees and all that the hub stored about it. Nothing of the
 * project may run. The database rows go last: until then the project stays listed, and deleting it
 * again finishes what an error or a crash left. A folder that is not the project's repository any
 * more stays on disk.
 */
export const eraseProject = Effect.fn("Projects.erase")(function* (
  dataDirectory: string,
  project: Project,
  threadIds: ReadonlyArray<ThreadId>,
) {
  // These IDs become paths to delete.
  if (![project.id, ...threadIds].every((id) => isUuid(id)))
    return yield* problem("This project has an invalid ID.");
  const database = yield* Database;
  const unreadable = () => problem("Could not delete the project's records. Try again.");
  const releases = yield* database
    .select({ id: publications.id })
    .from(publications)
    .where(eq(publications.projectId, project.id))
    .pipe(Effect.mapError(unreadable));
  const owned = yield* available(project);
  yield* io(async () => {
    const home = await realpath(dataDirectory);
    const folder = parkAt(project.folder, project.id, "the project folder");
    const worktrees = threadIds.map((id) => parkAt(Path.join(home, "worktrees", id), id));
    await park([...(owned ? [folder] : []), ...worktrees]);
    await Promise.all(
      [
        folder.to,
        ...worktrees.map(({ to }) => to),
        ...threadIds.flatMap((id) => [
          Path.join(home, "attachments", id),
          Path.join(home, "map-reviews", id + ".json"),
        ]),
        ...releases.flatMap(({ id }) => (isUuid(id) ? [artifact(home, id)] : [])),
        Path.join(home, "projects", project.id),
        // Its file names do not say which project they show. Previews render again on demand.
        Path.join(home, "cache", "story-thumbnails"),
      ].map(erase),
    );
    await removeEvidence(home, project.id, new Set(threadIds));
    // Studio runs on Windows and keeps its own copy of each worktree there.
    if (inLinuxEngine)
      await Promise.all(threadIds.map((id) => host(Schema.Void, "forget", [], id)));
    forgetKeys(project.id);
  });
  return yield* database
    .transaction((tx) =>
      Effect.gen(function* () {
        const own = tx
          .select({ id: threads.id })
          .from(threads)
          .where(eq(threads.projectId, project.id));
        yield* tx.delete(publications).where(eq(publications.projectId, project.id));
        yield* tx.delete(queuedMessages).where(inArray(queuedMessages.threadId, own));
        yield* tx.delete(turns).where(inArray(turns.threadId, own));
        yield* tx.delete(threads).where(eq(threads.projectId, project.id));
        yield* tx.delete(archivedPresets).where(eq(archivedPresets.projectId, project.id));
        yield* tx.delete(archivedArtwork).where(eq(archivedArtwork.projectId, project.id));
        yield* tx.delete(projects).where(eq(projects.id, project.id));
      }),
    )
    .pipe(Effect.mapError(unreadable), Effect.asVoid);
});
