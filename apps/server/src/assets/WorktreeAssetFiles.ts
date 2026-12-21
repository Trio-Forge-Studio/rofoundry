import { constants, type BigIntStats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, join, relative } from "node:path";

export const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

export const fileChanged = "File changed while it was being read. Try again after saving.";

export interface AssetDirectory {
  readonly path: string;
  readonly stat: BigIntStats;
}

const sameFile = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;

export async function safeDirectory(path: string): Promise<AssetDirectory | undefined> {
  try {
    const stat = await lstat(path, { bigint: true });
    if (stat.isDirectory() && relative(path, await realpath(path)) === "") return { path, stat };
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return undefined;
}

export async function sameDirectory(directory: AssetDirectory) {
  const current = await safeDirectory(directory.path);
  return current !== undefined && sameFile(directory.stat, current.stat);
}

export async function regularFile(path: string) {
  try {
    const stat = await lstat(path, { bigint: true });
    if (stat.isFile() && stat.nlink === 1n) return stat;
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return undefined;
}

export async function readRegularFile(
  directory: AssetDirectory,
  file: string,
  maxBytes: number,
): Promise<{ bytes: Uint8Array } | { error: string } | undefined> {
  if (file !== basename(file) || file === "." || file === "..") return undefined;
  const path = join(directory.path, file);
  const entry = await regularFile(path);
  if (!entry || relative(path, await realpath(path))) return undefined;
  const tooBig = { error: `File exceeds ${maxBytes / 1024} KiB.` };
  if (entry.size > maxBytes) return tooBig;
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.nlink !== 1n || !sameFile(entry, before)) return undefined;
    if (before.size > maxBytes) return tooBig;
    if (!(await sameDirectory(directory))) return { error: fileChanged };
    const current = await regularFile(path);
    if (!current || !sameFile(before, current)) return { error: fileChanged };
    const bytes = Buffer.allocUnsafe(Number(before.size) + 1);
    let length = 0;
    while (length < bytes.length) {
      // eslint-disable-next-line no-await-in-loop -- The previous read determines the offset.
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    const after = await handle.stat({ bigint: true });
    if (
      length !== Number(before.size) ||
      after.nlink !== 1n ||
      after.mtimeNs !== before.mtimeNs ||
      after.ctimeNs !== before.ctimeNs ||
      !(await sameDirectory(directory))
    ) {
      return { error: fileChanged };
    }
    return { bytes: bytes.subarray(0, length) };
  } finally {
    await handle.close();
  }
}
