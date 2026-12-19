import { readdir } from "node:fs/promises";
import { join } from "node:path";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { assert, it } from "@effect/vitest";
import { maxTurnImageBytes, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { imageType, make } from "./TurnImages.ts";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const threadId = ThreadId.make("0d0b5c0e-3f0c-4e0e-9a43-0f5a1f0f6f10");
const home = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped());

it("reads the image type from the bytes", () => {
  assert.strictEqual(imageType(Buffer.from(png, "base64")), "image/png");
  assert.strictEqual(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.strictEqual(imageType(Buffer.from("GIF89a....")), "image/gif");
  assert.strictEqual(imageType(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.isUndefined(imageType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")));
  assert.isUndefined(imageType(Buffer.from("RIFF\0\0\0\0WAVEfmt ")));
});

it.effect("stores an image under its thread and reads the same bytes back", () =>
  Effect.gen(function* () {
    const directory = yield* home;
    const images = make(directory);
    const [stored] = yield* images.save(threadId, [{ name: "bug.jpg", data: png }]);
    assert.deepStrictEqual(
      { name: stored?.name, mimeType: stored?.mimeType },
      { name: "bug.jpg", mimeType: "image/png" },
    );
    assert.match(stored!.id, /^[0-9a-f-]{36}\.png$/);
    assert.strictEqual(
      images.path(threadId, stored!.id),
      join(directory, "attachments", threadId, stored!.id),
    );
    assert.strictEqual(yield* images.read(threadId, stored!.id), png);
    yield* images.discard(threadId, [stored!]);
    assert.deepStrictEqual(
      yield* Effect.promise(() => readdir(join(directory, "attachments", threadId))),
      [],
    );
    const missing = yield* Effect.flip(images.read(threadId, stored!.id));
    assert.strictEqual(missing.reason, "This image is no longer available.");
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
