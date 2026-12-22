import { link, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { animationParts, decodeAnimation, type AnimationClip } from "@rofoundry/contracts";
import { ProjectId, ThreadId } from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { problem } from "../threads/Conversation.ts";
import { accept, list } from "./AnimationFiles.ts";
import { uploadRobloxAsset } from "./RobloxAssets.ts";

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
    { file: "lean.animation.json", clip: r15, sha256: expect.any(String) },
    { file: "nod.animation.json", clip: r6, sha256: expect.any(String) },
    { file: "partial.animation.json", error: expect.any(String) },
    { file: "too-big.animation.json", error: "File exceeds 256 KiB." },
  ]);
  await Promise.all([rm(nod), writeFile(partial, JSON.stringify(r6))]);
  const entries = await scan();
  expect(entries.map(({ file }) => file)).not.toContain("nod.animation.json");
  expect(entries).toContainEqual({
    file: "partial.animation.json",
    clip: r6,
    sha256: expect.any(String),
  });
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

it("uploads the clip the creator saw once, and records it until the clip changes", async () => {
  const { folder, directory, scan } = await workspace();
  await mkdir(directory);
  const file = "nod.animation.json";
  const name = "  A very  long nod that goes on for more than fifty characters  ";
  await writeFile(join(directory, file), JSON.stringify({ ...r6, name }));
  const upload = vi.fn(async (_input: { name: string; mime: string; bytes: Buffer }) => "456");
  const current = async () => {
    const [entry] = await scan();
    if (!entry || "error" in entry) throw new Error("The clip is missing.");
    return entry;
  };
  const run = async (sha256: string) =>
    Effect.runPromise(
      accept(
        join(folder, "hub"),
        folder,
        {
          projectId: ProjectId.make("project"),
          threadId: ThreadId.make(crypto.randomUUID()),
          file,
          sha256,
          creatorType: "user",
          creatorId: "123",
          apiKey: "fixture-key",
        },
        upload,
      ),
    );
  const seen = await current();
  expect(seen.roblox).toBeUndefined();
  await expect(run("0".repeat(64))).rejects.toMatchObject({
    reason: expect.stringContaining("changed"),
  });
  expect(upload).not.toHaveBeenCalled();

  expect(await run(seen.sha256)).toBe("456");
  expect(await run(seen.sha256)).toBe("456");
  expect(upload).toHaveBeenCalledOnce();
  const [sent] = upload.mock.calls[0]!;
  expect(sent.name).toBe("A very long nod that goes on for more than fifty c");
  expect(sent.mime).toBe("model/x-rbxm");
  expect(sent.bytes.toString()).toContain('class="KeyframeSequence"');
  expect(JSON.parse(await readFile(join(directory, "nod.roblox.json"), "utf8"))).toEqual({
    animationId: "456",
    sha256: seen.sha256,
  });

  await writeFile(join(directory, file), JSON.stringify({ ...r6, name }, null, 2) + "\r\n");
  expect((await current()).roblox).toEqual({ animationId: "456", current: true });
  await writeFile(join(directory, file), JSON.stringify({ ...r6, name, loop: true }));
  const edited = await current();
  expect(edited.roblox).toEqual({ animationId: "456", current: false });

  upload.mockRejectedValueOnce(problem("Roblox denied the asset upload."));
  await expect(run(edited.sha256)).rejects.toMatchObject({
    reason: "Roblox denied the asset upload.",
  });
  expect((await current()).roblox).toEqual({ animationId: "456", current: false });
  upload.mockResolvedValueOnce("789");
  expect(await run(edited.sha256)).toBe("789");
  expect((await current()).roblox).toEqual({ animationId: "789", current: true });
});

it("keeps the Roblox ID when it cannot be saved next to the clip", async () => {
  const { folder, directory, scan } = await workspace();
  await mkdir(directory);
  const file = "nod.animation.json";
  await writeFile(join(directory, file), JSON.stringify(r6));
  const [entry] = await scan();
  if (!entry || "error" in entry) throw new Error("The clip is missing.");
  const input = {
    projectId: ProjectId.make("project"),
    threadId: ThreadId.make(crypto.randomUUID()),
    file,
    sha256: entry.sha256,
    creatorType: "user" as const,
    creatorId: "123",
    apiKey: "fixture-key",
  };
  const run = () =>
    Effect.runPromise(accept(join(folder, "hub"), folder, input, uploadRobloxAsset));
  using fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      Response.json({ path: "operations/one", done: true, response: { assetId: 456 } }),
    );
  const record = join(directory, "nod.roblox.json");
  await mkdir(join(record, "blocked"), { recursive: true });
  await expect(run()).rejects.toMatchObject({ reason: expect.stringContaining("456") });
  await rm(record, { recursive: true });
  expect(await run()).toBe("456");
  expect(JSON.parse(await readFile(record, "utf8"))).toMatchObject({ animationId: "456" });
  expect(fetch).toHaveBeenCalledOnce();
});
