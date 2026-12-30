import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { ThreadError, type ReviewUpload } from "@rofoundry/contracts";
import type { AssetCreator, ProjectId } from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Store from "../art/Store.ts";
import { animationMime, type uploadRobloxAsset } from "../assets/RobloxAssets.ts";
import { uploadReceipt } from "../assets/UploadReceipt.ts";
import { safeDirectory } from "../assets/WorktreeAssetFiles.ts";
import { problem } from "../threads/Conversation.ts";
import { committedFiles, committedNames, type Additions } from "./Publisher.ts";

const io = <A>(run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      error instanceof ThreadError
        ? error
        : problem("Could not read the models and animations of this commit."),
  });

const manifest = /^art\/([a-z0-9-]+)\.json$/;
const recordOf = ({ kind, file }: Store.Revision) => `${kind}s/${file}.roblox.json`;
const productOf = ({ kind, product }: Store.Revision) => `art/${product}${Store.extension(kind)}`;

/** Finds the models and animations of a commit that Roblox does not have in this version. */
export const pendingUploads = Effect.fn("ArtUploads.pending")(function* (
  folder: string,
  commit: string,
) {
  const names = yield* committedNames(folder, commit, ["art", "models", "animations"]);
  const manifests = names.filter((name) => manifest.test(name));
  if (!manifests.length) return [];
  const records = names.filter((name) => name.endsWith(".roblox.json"));
  const files = yield* committedFiles(folder, commit, [...manifests, ...records]);
  const known = new Set(names);
  return yield* io(async () =>
    manifests.flatMap((name) => {
      const item = Store.parse(manifest.exec(name)![1]!, files.get(name) ?? Buffer.alloc(0));
      if (!("source" in item)) return [];
      const record = Store.uploaded(item.kind, files.get(recordOf(item)));
      if (record?.sha256 === Store.version(item)) return [];
      if (!known.has(productOf(item)) || !known.has(`art/${item.source}.blend`))
        throw problem(
          `Commit the files of ${item.file} in the art folder before requesting review.`,
        );
      return [{ revision: item, changed: record !== undefined }];
    }),
  );
});
export type PendingUpload = Effect.Success<ReturnType<typeof pendingUploads>>[number];

export const describeUpload = ({ revision, changed }: PendingUpload): ReviewUpload => ({
  file: revision.file,
  kind: revision.kind,
  name: revision.name,
  changed,
  imported: revision.imported === true,
});

/** Uploads each asset once per creator and returns the files that record their IDs. */
export const uploadArt = Effect.fn("ArtUploads.upload")(function* (
  {
    home,
    projectId,
    folder,
    commit,
    creator,
    apiKey,
    again,
  }: {
    home: string;
    projectId: ProjectId;
    folder: string;
    commit: string;
    creator: AssetCreator;
    apiKey: string;
    again: boolean;
  },
  uploads: readonly PendingUpload[],
  upload: typeof uploadRobloxAsset,
) {
  const additions = new Map<string, string>();
  for (const { revision } of uploads) {
    const { kind, name, product, file } = revision;
    const path = productOf(revision);
    const bytes = (yield* committedFiles(folder, commit, [path])).get(path);
    if (!bytes || Store.digest(bytes) !== product)
      return yield* problem(`The files of ${file} changed in this commit. Build it again.`);
    const id = yield* io((signal) =>
      upload(
        {
          name: Array.from(name.trim().replaceAll(/\s+/g, " ")).slice(0, 50).join("").trim(),
          mime: kind === "model" ? "model/fbx" : animationMime,
          bytes,
          creatorType: creator.type,
          creatorId: creator.id,
          apiKey,
          again,
        },
        uploadReceipt(home, projectId, product, creator),
        signal,
      ),
    ).pipe(
      Effect.mapError(
        ({ reason, operation }) =>
          new ThreadError({ reason: `${name}: ${reason}`, ...(operation ? { operation } : {}) }),
      ),
    );
    additions.set(
      recordOf(revision),
      JSON.stringify({ [kind + "Id"]: id, sha256: Store.version(revision) }, null, 2) + "\n",
    );
  }
  return additions;
});

/** Records the IDs in the thread's branch, so that the next publication and the other threads have them. */
export const recordIds = (folder: string, additions: Additions) =>
  Effect.promise(async () => {
    const files: string[] = [];
    for (const [path, text] of additions) {
      const [name = "", file = ""] = path.split("/");
      // The thread can have deleted the asset since the review.
      // eslint-disable-next-line no-await-in-loop -- A few small files.
      const art = await safeDirectory(join(folder, "art"));
      const slug = file.slice(0, -".roblox.json".length);
      // eslint-disable-next-line no-await-in-loop -- A few small files.
      if (!art || !(await Store.read(art, slug + ".json", Store.manifestLimit))) continue;
      // eslint-disable-next-line no-await-in-loop -- A few small files.
      await Store.atomic(await Store.directory(folder, name), file, text);
      files.push(path);
    }
    if (!files.length) return;
    const git = (...args: string[]) =>
      promisify(execFile)("git", args, { cwd: folder, windowsHide: true, timeout: 60_000 });
    await git("add", "--", ...files);
    await git(
      "-c",
      "user.name=Rofoundry",
      "-c",
      "user.email=rofoundry@localhost",
      "commit",
      "--no-gpg-sign",
      "--only",
      "-m",
      "chore: record Roblox asset IDs",
      "--",
      ...files,
    );
  }).pipe(
    // The IDs stay in the receipts, and the files stay in the worktree for the next commit.
    Effect.catchDefect(() => Effect.logWarning("Could not commit the Roblox asset IDs.")),
  );
