import { stat } from "node:fs/promises";
import * as Path from "node:path";

import type { TurnFile } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";

import { inLinuxEngine } from "../wsl/Channel.ts";
import { problem } from "./Conversation.ts";

/**
 * The path as this server reads it. The desktop runs on Windows, so an engine inside WSL reads a
 * drive path under /mnt and a path of its own distribution without the share in front.
 */
export function serverPath(path: string, linux = inLinuxEngine) {
  if (!linux) return path;
  const drive = /^([A-Za-z]):[\\/]/.exec(path);
  if (drive) return `/mnt/${drive[1]!.toLowerCase()}/${path.slice(3).replaceAll("\\", "/")}`;
  const share = /^\\\\(?:wsl\.localhost|wsl\$)\\[^\\]+(\\.*)?$/i.exec(path);
  if (share) return (share[1] ?? "\\").replaceAll("\\", "/");
  return path;
}

/** The last part of a Windows or POSIX path. */
export const fileName = (path: string) =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .at(-1) || path;

/** Checks that each attached file or folder is there, and gives each path as the server reads it. */
export const check = Effect.fn("TurnFiles.check")(function* (
  files: ReadonlyArray<TurnFile>,
  linux = inLinuxEngine,
) {
  const checked = new Map<string, TurnFile>();
  for (const { kind, path: sent } of files) {
    const path = serverPath(sent, linux);
    const absolute = linux ? Path.posix.isAbsolute(path) : Path.isAbsolute(path);
    const found = absolute
      ? yield* Effect.promise(() => stat(path).catch(() => undefined))
      : undefined;
    if (!found || (kind === "folder" ? !found.isDirectory() : !found.isFile()))
      return yield* problem(`${fileName(sent)} is no longer available.`);
    checked.set(path, { kind, path });
  }
  return [...checked.values()];
});

/** The lines that point the agent to a message's files and folders. */
export const describe = (files: ReadonlyArray<TurnFile>) =>
  files.map(({ kind, path }) =>
    kind === "folder"
      ? `[Attached folder ${JSON.stringify(fileName(path))} is at: ${path}]`
      : `[Attached file ${JSON.stringify(fileName(path))} is at: ${path}]`,
  );
