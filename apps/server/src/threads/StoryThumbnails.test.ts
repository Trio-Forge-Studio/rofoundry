import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ThreadId } from "@rofoundry/contracts";
import { expect, it } from "vitest";
import { storyThumbnails } from "./StoryThumbnails.ts";

const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const story = "tests/hud.story.luau";
const thread = ThreadId.make(randomUUID());

it("reuses disk thumbnails between sessions and replaces only the matching story", async () => {
  const home = await mkdtemp(join(tmpdir(), "rofoundry-thumbnails-"));
  try {
    const first = storyThumbnails(home, "renderer");
    await first(thread, story, "original").save(image);
    const next = storyThumbnails(home, "renderer");
    expect(await next(thread, story, "original").read()).toEqual(image);
    expect(await next(ThreadId.make(randomUUID()), story, "original").read()).toBeUndefined();
    expect(await next(thread, "src/hud.story.ts", "original").read()).toBeUndefined();
    expect(await next(thread, story, "updated").read()).toBeUndefined();
    expect(
      await storyThumbnails(home, "upgrade")(thread, story, "original").read(),
    ).toBeUndefined();
    await next(thread, story, "updated").save(image);
    expect(await next(thread, story, "original").read()).toBeUndefined();
    const directory = join(home, "cache", "story-thumbnails");
    const files = await readdir(directory);
    expect(files).toHaveLength(1);
    const file = files[0];
    if (!file) throw new Error("Missing thumbnail");
    await writeFile(join(directory, file), image, { flag: "a" });
    expect(await next(thread, story, "updated").read()).toBeUndefined();
    await next(thread, story, "updated").save(image);
    expect(await next(thread, story, "updated").read()).toEqual(image);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("treats an unwritable cache as a miss", async () => {
  const home = await mkdtemp(join(tmpdir(), "rofoundry-thumbnails-"));
  try {
    await writeFile(join(home, "cache"), "occupied");
    const entry = storyThumbnails(home, "renderer")(thread, story, "revision");
    await entry.save(image);
    expect(await entry.read()).toBeUndefined();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
