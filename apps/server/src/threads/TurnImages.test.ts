import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, it } from "@effect/vitest";
import {
  maxTurnImageBytes,
  maxTurnThumbnailBytes,
  ThreadId,
  turnImageType,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { make } from "./TurnImages.ts";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const webp = Buffer.from("RIFF\0\0\0\0WEBPVP8 ").toString("base64");
const gif = Buffer.from("GIF89a....").toString("base64");
const threadId = ThreadId.make("0d0b5c0e-3f0c-4e0e-9a43-0f5a1f0f6f10");
const home = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped());

it("reads the image type from the bytes", () => {
  assert.strictEqual(turnImageType(Buffer.from(png, "base64")), "image/png");
  assert.strictEqual(turnImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.strictEqual(turnImageType(Buffer.from("GIF89a....")), "image/gif");
  assert.strictEqual(turnImageType(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.isUndefined(turnImageType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")));
  assert.isUndefined(turnImageType(Buffer.from("RIFF\0\0\0\0WAVEfmt ")));
});

it.effect("stores an image once under the hash of its bytes and reads it back", () =>
  Effect.gen(function* () {
    const directory = yield* home;
    const images = make(directory);
    const files = () => Effect.promise(() => readdir(join(directory, "attachments", threadId)));
    const [stored, ...others] = yield* images.save(threadId, [
      { name: "bug.jpg", data: png, thumbnail: webp, width: 1, height: 1 },
      { name: "again.png", data: png },
    ]);
    assert.deepStrictEqual(others, []);
    assert.deepStrictEqual(stored, {
      id: createHash("sha256").update(Buffer.from(png, "base64")).digest("hex") + ".png",
      name: "bug.jpg",
      mimeType: "image/png",
      width: 1,
      height: 1,
    });
    const { id } = stored!;
    assert.strictEqual(images.path(threadId, id), join(directory, "attachments", threadId, id));
    assert.strictEqual(yield* images.read(threadId, id), png);
    assert.strictEqual(yield* images.url(threadId, id), "data:image/png;base64," + png);
    assert.strictEqual(yield* images.url(threadId, id, true), "data:image/webp;base64," + webp);

    // A later turn with the same image adds no file and keeps the first thumbnail.
    assert.deepStrictEqual(
      yield* images.save(threadId, [{ name: "later.png", data: png, thumbnail: png }]),
      [{ id: stored!.id, name: "later.png", mimeType: "image/png" }],
    );
    assert.deepStrictEqual((yield* files()).toSorted(), [id, id.replace(".png", ".thumb")]);
    assert.strictEqual(yield* images.url(threadId, id, true), "data:image/webp;base64," + webp);
    const missing = yield* Effect.flip(images.read(threadId, id.replace(/^./, "0")));
    assert.strictEqual(missing.reason, "This image is no longer available.");
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("shows the image itself when its thumbnail is missing or unusable", () =>
  Effect.gen(function* () {
    const images = make(yield* home);
    const text = Buffer.from("not an image").toString("base64");
    const large = Buffer.concat([Buffer.from(webp, "base64"), Buffer.alloc(maxTurnThumbnailBytes)]);
    const stored = yield* images.save(threadId, [
      { name: "plain.png", data: png },
      { name: "text.gif", data: gif, thumbnail: text },
      { name: "large.webp", data: webp, thumbnail: large.toString("base64") },
    ]);
    assert.deepStrictEqual(
      yield* Effect.forEach(stored, ({ id }) => images.url(threadId, id, true)),
      [
        "data:image/png;base64," + png,
        "data:image/gif;base64," + gif,
        "data:image/webp;base64," + webp,
      ],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);

it.effect("refuses a file that is not an image, an oversized image and a path outside", () =>
  Effect.gen(function* () {
    const directory = yield* home;
    const images = make(directory);
    const text = Buffer.from("not an image").toString("base64");
    const refused = yield* Effect.flip(
      images.save(threadId, [
        { name: "ok.png", data: png },
        { name: "notes.png", data: text },
      ]),
    );
    assert.strictEqual(refused.reason, "Attach a PNG, JPEG, GIF or WebP image.");
    const large = Buffer.concat([Buffer.from(png, "base64"), Buffer.alloc(maxTurnImageBytes)]);
    const tooLarge = yield* Effect.flip(
      images.save(threadId, [{ name: "large.png", data: large.toString("base64") }]),
    );
    assert.strictEqual(tooLarge.reason, "An attached image is too large.");
    assert.isFalse(yield* (yield* FileSystem.FileSystem).exists(join(directory, "attachments")));
    assert.isUndefined(images.path(threadId, "../../rofoundry.sqlite"));
    yield* Effect.flip(images.read(threadId, "../../rofoundry.sqlite"));
  }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
);
