import { execFileSync } from "node:child_process";
import { createHash, type Hash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { storyArchive } from "./downloads.ts";
import { desktopDirectory } from "./electron.ts";

/** Git Bash puts GNU tar first on PATH, and that one reads `D:\\archive.tar.gz` as a file on the host `D`. */
export const tar =
  process.platform === "win32"
    ? join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe")
    : "tar";

/** Keep the dev rebuild synchronous without holding the entire renderer archive in memory. */
export function hashStoryArchive(archive: string, ...hashes: Hash[]) {
  const chunk = Buffer.alloc(256 * 1024);
  const file = openSync(archive, "r");
  try {
    for (;;) {
      const length = readSync(file, chunk);
      if (!length) break;
      for (const hash of hashes) hash.update(chunk.subarray(0, length));
    }
  } finally {
    closeSync(file);
  }
}

/** A story bundle packs all of `data` and stays on this machine, so leave out what only slows it down. */
function trim(target: string) {
  // Recordings for the tests of r-interface. Neither engine reads them.
  rmSync(join(target, "data/studio"), { recursive: true, force: true });
  const file = join(target, "tools/web/bundle.mjs");
  const source = readFileSync(file, "utf8");
  const before = "gzipSync(bytes, { level: 9 })";
  if (!source.includes(before)) throw new Error("Upstream source changed in " + file);
  writeFileSync(file, source.replace(before, "gzipSync(bytes, { level: 1 })"));
}

export function unpackStories(
  archive = storyArchive.file,
  target = join(desktopDirectory, "dist-electron/rur"),
) {
  if (process.platform !== "win32") return;
  const stamp = join(target, "archive.sha256");
  const sha = createHash("sha256");
  hashStoryArchive(archive, sha);
  // Change this with trim(), so that existing checkouts unpack again.
  sha.update("trim-1");
  const digest = sha.digest("hex");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return;
  // An archive of another version leaves files under other names, and the Linux engine copies this folder.
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  execFileSync(tar, ["-xzf", archive, "-C", target], { stdio: "inherit" });
  trim(target);
  // Written last, so a stopped run unpacks again. The Linux engine stages its copy of the renderer
  // once for each archive.
  writeFileSync(stamp, digest);
}

if (import.meta.main) unpackStories();
