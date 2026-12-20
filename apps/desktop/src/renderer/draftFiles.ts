import { maxTurnFiles, TurnFile } from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";

import { imageProblem } from "./draftImages.ts";
import type { DraftKey } from "./drafts.ts";
import { workspaceValue } from "./workspaceStorage.ts";

/** The files and folders a thread's draft points to. They survive a restart like its text. */
export const draftFiles = Atom.family((key: DraftKey) =>
  workspaceValue(`files-v1:${key}`, Schema.Array(TurnFile)),
);

/** The last part of a Windows or POSIX path. */
export const fileName = (path: string) =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .at(-1) || path;

/**
 * Adds files and folders to a draft, each path once, up to the limit. Reports the limit when it
 * leaves some out.
 */
export function attachFiles(
  registry: AtomRegistry.AtomRegistry,
  key: DraftKey,
  files: readonly TurnFile[],
) {
  if (!files.length) return;
  const atom = draftFiles(key);
  const all = [...(registry.get(atom) ?? [])];
  for (const file of files)
    if (!all.some((other) => other.path === file.path)) all.push({ ...file });
  registry.set(atom, all.slice(0, maxTurnFiles));
  if (all.length > maxTurnFiles) registry.set(imageProblem(key), "fileCount");
  else if (registry.get(imageProblem(key)) === "fileCount")
    registry.set(imageProblem(key), undefined);
}

/** The draft files and folders that a message did not send. */
export function unsentFiles(
  files: readonly TurnFile[] | undefined,
  sent: readonly TurnFile[] | undefined,
) {
  if (!files || !sent?.length) return files;
  const paths = new Set(sent.map((file) => file.path));
  const left = files.filter((file) => !paths.has(file.path));
  return left.length ? left : undefined;
}
