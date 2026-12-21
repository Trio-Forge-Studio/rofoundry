import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { animationParts, decodeAnimation, type AnimationClip } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished } from "vitest";
import { list } from "./AnimationFiles.ts";

const r6: AnimationClip = {
  version: 1,
  name: "Nod",
  rig: "R6",
  duration: 0.5,
  loop: false,
  tracks: [
    {
      joint: "Head",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 0.5, rotation: [20, 0, 0] },
      ],
    },
  ],
};
const r15: AnimationClip = {
  ...r6,
  name: "Lean",
  rig: "R15",
  tracks: [{ joint: "LowerTorso", keys: [{ time: 0, rotation: [0, 0, 5], position: [1, 0, 0] }] }],
};

async function workspace() {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "rofoundry-animation-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
  const directory = join(folder, "animations");
  return { folder, directory, scan: () => Effect.runPromise(list(folder)) };
}

it("lists both rigs in filename order, including errors, repairs and removals", async () => {
  const { directory, scan } = await workspace();
  expect(await scan()).toEqual([]);
  const nested = join(directory, "nested.animation.json");
  await mkdir(nested, { recursive: true });
  const lean = join(directory, "lean.animation.json");
  const nod = join(directory, "nod.animation.json");
  const partial = join(directory, "partial.animation.json");
  await Promise.all([
    writeFile(lean, JSON.stringify(r15)),
    writeFile(nod, JSON.stringify(r6).padEnd(256 * 1024)),
    writeFile(partial, '{"version":'),
    writeFile(join(directory, "invalid--slug.animation.json"), ""),
    writeFile(join(directory, "invalid-utf8.animation.json"), Buffer.from([0xff])),
    writeFile(join(directory, "too-big.animation.json"), Buffer.alloc(256 * 1024 + 1)),
    writeFile(join(nested, "hidden.animation.json"), JSON.stringify(r6)),
  ]);
  expect(await scan()).toEqual([
    {
      file: "invalid--slug.animation.json",
      error: expect.stringContaining("lowercase hyphenated"),
    },
    { file: "invalid-utf8.animation.json", error: expect.stringMatching(/utf-8/i) },
    { file: "lean.animation.json", clip: r15 },
    { file: "nod.animation.json", clip: r6 },
    { file: "partial.animation.json", error: expect.any(String) },
    { file: "too-big.animation.json", error: "File exceeds 256 KiB." },
  ]);
  await Promise.all([rm(nod), writeFile(partial, JSON.stringify(r6))]);
  const entries = await scan();
  expect(entries.map(({ file }) => file)).not.toContain("nod.animation.json");
  expect(entries).toContainEqual({ file: "partial.animation.json", clip: r6 });
});

it("rejects malformed or out-of-range fields and keys", () => {
  const key = { time: 0, rotation: [0, 0, 0] };
  const track = { joint: "Head", keys: [key] };
  const withKeys = (...keys: unknown[]) => ({ ...r6, tracks: [{ ...track, keys }] });
  const invalid = [
    { ...r6, version: 2 },
    { ...r6, name: " " },
    { ...r6, name: "a".repeat(81) },
    { ...r6, duration: 0 },
    { ...r6, extra: true },
    { ...r6, tracks: [] },
    { ...r15, tracks: [{ ...track, joint: "Torso" }] },
    { ...r6, tracks: [track, track] },
    { ...r6, tracks: [{ ...track, extra: true }] },
    withKeys(),
    withKeys(key, key),
    withKeys({ ...key, time: -0.1 }),
    withKeys({ ...key, time: 0.6 }),
    withKeys({ ...key, rotation: [0, 0, 3601] }),
    withKeys({ ...key, rotation: [0, 0] }),
    withKeys({ ...key, position: [-101, 0, 0] }),
    withKeys({ ...key, extra: true }),
    withKeys(...Array.from({ length: 257 }, (_, index) => ({ ...key, time: index / 512 }))),
    {
      ...r15,
      duration: 30,
      tracks: animationParts.R15.slice(0, 9).map((joint) => ({
        joint,
        keys: Array.from({ length: 256 }, (_, index) => ({ ...key, time: index / 10 })),
      })),
    },
  ];
  for (const clip of invalid) expect(() => decodeAnimation(JSON.stringify(clip))).toThrow();
  expect(() =>
    decodeAnimation(JSON.stringify(r6).replace('"duration":0.5', '"duration":1e999')),
  ).toThrow();
});

it("skips a linked directory and files with symbolic or hard links", async () => {
  const { folder, directory, scan } = await workspace();
  const external = join(folder, "outside");
  await mkdir(external);
  const file = join(external, "outside.animation.json");
  await writeFile(file, JSON.stringify(r6));
  await symlink(external, directory, process.platform === "win32" ? "junction" : "dir");
  expect(await scan()).toEqual([]);
  await rm(directory);
  await mkdir(directory);
  await link(file, join(directory, "hard-link.animation.json"));
  if (process.platform !== "win32") {
    await symlink(file, join(directory, "soft-link.animation.json"));
  }
  expect(await scan()).toEqual([]);
});

it("caps the clip count and skips hard links when counting clips", async () => {
  const { folder, directory, scan } = await workspace();
  await mkdir(directory);
  const external = join(folder, "outside.animation.json");
  await writeFile(external, JSON.stringify(r6));
  await link(external, join(directory, "hard-link.animation.json"));
  await Promise.all(
    Array.from({ length: 32 }, (_, index) =>
      writeFile(join(directory, `clip-${index}.animation.json`), ""),
    ),
  );
  expect(await scan()).toHaveLength(32);
  await writeFile(join(directory, "one-too-many.animation.json"), "");
  await expect(scan()).rejects.toMatchObject({
    reason: "The animations directory exceeds 32 clips.",
  });
});

it("caps the entry count even with no clips", async () => {
  const { directory, scan } = await workspace();
  await mkdir(directory);
  await Promise.all(
    Array.from({ length: 1024 }, (_, index) => writeFile(join(directory, `ignored-${index}`), "")),
  );
  expect(await scan()).toEqual([]);
  await writeFile(join(directory, "one-too-many"), "");
  await expect(scan()).rejects.toMatchObject({
    reason: "The animations directory exceeds 1024 entries.",
  });
});
