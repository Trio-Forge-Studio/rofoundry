import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { tar, unpackStories } from "./stories.ts";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "rofoundry-stories-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function pack(bundler: string) {
  const source = join(folder, "source");
  await mkdir(join(source, "data/studio"), { recursive: true });
  await mkdir(join(source, "data/parity"), { recursive: true });
  await mkdir(join(source, "tools/web"), { recursive: true });
  await writeFile(join(source, "data/studio/recording.json"), "{}");
  await writeFile(join(source, "data/parity/installed.json"), "{}");
  await writeFile(join(source, "tools/web/bundle.mjs"), bundler);
  const archive = join(folder, "archive.tar.gz");
  execFileSync(tar, ["-czf", archive, "-C", source, "."]);
  return { archive, source };
}

test.runIf(process.platform === "win32")(
  "a checkout unpacked before the trim gets the trimmed renderer",
  async () => {
    const { archive, source } = await pack("const gz = zlib.gzipSync(bytes, { level: 9 });\n");
    const digest = createHash("sha256")
      .update(await readFile(archive))
      .digest("hex");
    await writeFile(join(source, "archive.sha256"), digest);

    unpackStories(archive, source);

    expect(existsSync(join(source, "data/studio"))).toBe(false);
    expect(existsSync(join(source, "data/parity/installed.json"))).toBe(true);
    expect(await readFile(join(source, "tools/web/bundle.mjs"), "utf8")).toBe(
      "const gz = zlib.gzipSync(bytes, { level: 1 });\n",
    );
    // The WSL setup accepts only a SHA-256 digest here, and a new one makes it stage a new copy.
    const stamp = await readFile(join(source, "archive.sha256"), "utf8");
    expect(stamp).toMatch(/^[a-f0-9]{64}$/);
    expect(stamp).not.toBe(digest);
  },
);

test.runIf(process.platform === "win32")(
  "a bundler that upstream changed stops the build without a stamp",
  async () => {
    const { archive } = await pack("const gz = zlib.brotliCompressSync(bytes);\n");
    const target = join(folder, "rur");

    expect(() => unpackStories(archive, target)).toThrow("Upstream source changed");
    expect(existsSync(join(target, "archive.sha256"))).toBe(false);
  },
);
