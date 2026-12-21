import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RigModel } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished } from "vitest";
import { list } from "./RigFiles.ts";

it("lists direct rig revisions by name and reports invalid UTF-8, filenames and sizes", async () => {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "rofoundry-rig-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
  const directory = join(folder, "rigs");
  const nested = join(directory, "nested.rig.json");
  const model: RigModel = {
    version: 1,
    name: "Pivot",
    rootHeight: 0,
    joints: [
      {
        name: "Pivot",
        parent: "HumanoidRootPart",
        offset: [0, 0, 0],
        parts: [{ shape: "Ball", size: [1, 1, 1], position: [0, 0, 0], color: "#ffffff" }],
      },
    ],
    clips: [],
  };
  const source = JSON.stringify(model);
  await mkdir(nested, { recursive: true });
  await Promise.all([
    writeFile(join(directory, "intact.rig.json"), source.padEnd(256 * 1024)),
    writeFile(join(directory, "invalid--slug.rig.json"), source),
    writeFile(join(directory, "too-big.rig.json"), source.padEnd(256 * 1024 + 1)),
    writeFile(join(directory, "encoding.rig.json"), Buffer.from([0xff])),
    writeFile(join(directory, "ignored.animation.json"), source),
    writeFile(join(nested, "hidden.rig.json"), source),
  ]);
  expect(await Effect.runPromise(list(folder))).toEqual([
    { file: "encoding.rig.json", error: expect.stringMatching(/utf-8/i) },
    { file: "intact.rig.json", model },
    { file: "invalid--slug.rig.json", error: expect.stringContaining("lowercase hyphenated") },
    { file: "too-big.rig.json", error: "File exceeds 256 KiB." },
  ]);
  expect(await Effect.runPromise(list(folder, "intact.rig.json"))).toEqual([
    { file: "intact.rig.json", model },
  ]);
});
