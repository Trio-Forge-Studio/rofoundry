import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vfxGuideExample } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished } from "vitest";
import { list, saveVfx } from "./VfxFiles.ts";

async function workspace() {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "rofoundry-vfx-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
  const directory = join(folder, "vfx");
  return { folder, directory, scan: () => Effect.runPromise(list(folder)) };
}

it("keeps valid effects visible through malformed edits and observes deletion", async () => {
  const { directory, scan } = await workspace();
  expect(await scan()).toEqual([]);
  await mkdir(directory);
  const valid = join(directory, "impact.vfx.json");
  const partial = join(directory, "partial.vfx.json");
  const nested = join(directory, "ignored");
  await mkdir(nested);
  await Promise.all([
    writeFile(valid, JSON.stringify(vfxGuideExample)),
    writeFile(partial, '{"version":'),
    writeFile(join(directory, "invalid-name!.vfx.json"), ""),
    writeFile(join(directory, "too-big.vfx.json"), Buffer.alloc(128 * 1024 + 1)),
    writeFile(join(nested, "hidden.vfx.json"), JSON.stringify(vfxGuideExample)),
  ]);
  expect(await scan()).toEqual([
    { file: "impact.vfx.json", effect: vfxGuideExample },
    { file: "invalid-name!.vfx.json", error: expect.stringContaining("lowercase hyphenated") },
    { file: "partial.vfx.json", error: expect.any(String) },
    { file: "too-big.vfx.json", error: "File exceeds 128 KiB." },
  ]);
  await Promise.all([rm(valid), writeFile(partial, JSON.stringify(vfxGuideExample))]);
  expect(await scan()).toEqual([
    { file: "invalid-name!.vfx.json", error: expect.any(String) },
    { file: "partial.vfx.json", effect: vfxGuideExample },
    { file: "too-big.vfx.json", error: expect.any(String) },
  ]);
});

it("skips a junction or symlink in place of the VFX directory and externally linked files", async () => {
  const { folder, directory, scan } = await workspace();
  const external = join(folder, "outside-vfx");
  await mkdir(external);
  const outsideFile = join(external, "outside.vfx.json");
  await writeFile(outsideFile, JSON.stringify(vfxGuideExample));
  await symlink(external, directory, process.platform === "win32" ? "junction" : "dir");
  expect(await scan()).toEqual([]);
  await expect(
    Effect.runPromise(saveVfx(folder, JSON.stringify(vfxGuideExample))),
  ).rejects.toMatchObject({ reason: expect.stringContaining("regular vfx") });
  await rm(directory);
  await mkdir(directory);
  await link(outsideFile, join(directory, "hard-link.vfx.json"));
  if (process.platform !== "win32") {
    await symlink(outsideFile, join(directory, "soft-link.vfx.json"));
  }
  expect(await scan()).toEqual([]);
});

it("rejects an oversized effect directory without reading each file", async () => {
  const { directory, scan } = await workspace();
  await mkdir(directory);
  await Promise.all(
    Array.from({ length: 33 }, (_, index) =>
      writeFile(join(directory, `effect-${index}.vfx.json`), ""),
    ),
  );
  await expect(scan()).rejects.toMatchObject({ reason: "The vfx directory exceeds 32 effects." });
});
