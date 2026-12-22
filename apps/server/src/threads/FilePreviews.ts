import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as Path from "node:path";
import { promisify } from "node:util";

import { turnImageType, type FilePreview } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";

import { inLinuxEngine } from "../wsl/Channel.ts";
import { problem } from "./Conversation.ts";
import { serverPath } from "./TurnFiles.ts";

const execute = promisify(execFile);
const maxImageBytes = 32 * 1024 * 1024;
const maxTextBytes = 1024 * 1024;

/**
 * The file a reply means by `path`, from `folder`. An agent on Windows works in Git Bash, which has
 * its own names for the drives and the temporary folder. A network path is refused: Windows would
 * sign in to whatever computer the reply names.
 */
export function locate(
  folder: string,
  path: string,
  { windows = process.platform === "win32", linux = inLinuxEngine, temporary = tmpdir() } = {},
) {
  if (!windows) return Path.posix.resolve(folder, serverPath(path, linux));
  const local = path
    .replace(/^\/tmp(?=\/|$)/, () => temporary)
    .replace(/^\/([a-z])(?=\/|$)/i, (_, drive: string) => drive.toUpperCase() + ":/");
  const located = Path.win32.resolve(folder, local);
  return /^[a-z]:\\/i.test(located) ? located : undefined;
}

/** The one file of the worktree whose path ends in `path`. Agents often give only a file's name. */
async function search(folder: string, path: string, signal: AbortSignal) {
  const name = path.replaceAll("\\", "/").replace(/^(?:\.?\/)+/, "");
  const { stdout } = await execute(
    "git",
    [
      "-c",
      "core.fsmonitor=false",
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ":(glob)**/" + name.replace(/[*?[\]\\]/g, "\\$&"),
    ],
    { cwd: folder, timeout: 10_000, windowsHide: true, signal },
  );
  const found = [...new Set(stdout.split("\0").filter(Boolean))];
  return found.length === 1 ? Path.join(folder, found[0]!) : undefined;
}

const fileInfo = (path: string) =>
  stat(path).then(
    (info) => (info.isFile() ? info : undefined),
    () => undefined,
  );

async function preview(path: string): Promise<FilePreview | undefined> {
  const info = await fileInfo(path);
  if (!info || info.size > maxImageBytes) return undefined;
  const bytes = await readFile(path);
  // An <img> runs no script of an SVG and loads nothing it refers to.
  const type = /\.svg$/i.test(path) ? "image/svg+xml" : turnImageType(bytes);
  if (type) return { kind: "image", url: `data:${type};base64,${bytes.toString("base64")}` };
  if (bytes.byteLength > maxTextBytes || bytes.includes(0)) return undefined;
  return { kind: "text", text: bytes.toString("utf8") };
}

/** Reads a file that a reply names. A relative path starts at the worktree, then at `folders`. */
export const read = (folder: string, path: string, folders: ReadonlyArray<string>) =>
  Effect.tryPromise({
    try: async (signal) => {
      const relative = !/^(?:[\\/]|[a-z]:)/i.test(path);
      const places = relative
        ? [folder, ...folders.map((place) => locate(folder, place))]
        : [folder];
      const files = await Promise.all(
        places.map(async (place) => {
          const file = place && locate(place, path);
          return file && (await fileInfo(file)) ? file : undefined;
        }),
      );
      const file = files.find(Boolean) ?? (relative && (await search(folder, path, signal)));
      return file ? await preview(file) : undefined;
    },
    catch: () => problem("Could not read this file."),
  }).pipe(
    Effect.filterOrFail(
      (shown) => shown !== undefined,
      () => problem("This file has no preview."),
    ),
  );
