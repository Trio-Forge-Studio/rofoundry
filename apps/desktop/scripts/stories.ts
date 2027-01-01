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
export function hashStoryArchive(...hashes: Hash[]) {
  const chunk = Buffer.alloc(256 * 1024);
  const file = openSync(storyArchive.file, "r");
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

export function unpackStories() {
  if (process.platform !== "win32") return;
  const target = join(desktopDirectory, "dist-electron/rur");
  const stamp = join(target, "archive.sha256");
  const sha = createHash("sha256");
  hashStoryArchive(sha);
  const digest = sha.digest("hex");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return;
  // An archive of another version leaves files under other names, and the Linux engine copies this folder.
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  execFileSync(tar, ["-xzf", storyArchive.file, "-C", target], { stdio: "inherit" });
  // Written last, so a stopped run unpacks again. The Linux engine stages its copy of the renderer
  // once for each archive.
  writeFileSync(stamp, digest);
}

if (import.meta.main) unpackStories();
