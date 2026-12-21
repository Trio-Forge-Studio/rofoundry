import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ThreadId } from "@rofoundry/contracts";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const maxBytes = 128 * 1024 * 1024;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function prune(directory: string) {
  const files = (await readdir(directory)).filter((name) => /^[a-f0-9]{64}\.thumb$/.test(name));
  const entries = await Promise.all(
    files.map(async (name) => {
      const path = join(directory, name);
      const { mtimeMs, size } = await stat(path);
      return { path, mtimeMs, size };
    }),
  );
  let bytes = 0;
  const expired = entries
    .toSorted((a, b) => b.mtimeMs - a.mtimeMs)
    .filter(({ size }) => {
      bytes += size;
      return bytes > maxBytes;
    });
  await Promise.all(expired.map(({ path }) => rm(path, { force: true })));
}

export function storyThumbnails(dataDirectory: string, renderer: string) {
  const directory = join(dataDirectory, "cache", "story-thumbnails");
  let writes = 0;
  return (threadId: ThreadId, story: string, revision: string) => {
    // Replace one file per story. The checksum binds its PNG to the render inputs.
    const key = digest(JSON.stringify([threadId, story]));
    const path = join(directory, key + ".thumb");
    const checksum = (image: Buffer) =>
      createHash("sha256")
        .update(JSON.stringify([key, renderer, revision]))
        .update(image)
        .digest();
    return {
      async read() {
        const file = await readFile(path).catch(() => undefined);
        if (!file) return undefined;
        const image = file.subarray(32);
        return image.subarray(0, png.length).equals(png) &&
          file.subarray(0, 32).equals(checksum(image))
          ? image
          : undefined;
      },
      async save(image: Buffer) {
        const temp = join(directory, randomUUID() + ".tmp");
        try {
          await mkdir(directory, { recursive: true });
          await writeFile(temp, Buffer.concat([checksum(image), image]), { flag: "wx" });
          await rename(temp, path);
          if (writes++ % 32 === 0) await prune(directory);
        } catch {
          // A full or read-only cache must not break a successfully rendered preview.
          await rm(temp, { force: true }).catch(() => undefined);
        }
      },
    };
  };
}
