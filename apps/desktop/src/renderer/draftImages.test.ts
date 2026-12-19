import { assert, it } from "@effect/vitest";
import { maxTurnImages, ThreadId } from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import {
  attachImages,
  draftImages,
  encodings,
  fitWithin,
  imageProblem,
  imageType,
  imageUploads,
  unsentImages,
  type DraftImage,
} from "./draftImages.ts";

const thread = ThreadId.make(crypto.randomUUID());
const image = (name: string): DraftImage => ({
  id: crypto.randomUUID(),
  name,
  url: "data:image/png;base64," + btoa(name),
});
const file = (name: string, type = "image/png") => new File([name], name, { type });
const prepare = async (source: File) =>
  source.type === "image/png" ? image(source.name) : ("type" as const);

it("accepts the four image types and goes by the extension when a file has no type", () => {
  assert.strictEqual(imageType({ name: "a.bin", type: "image/webp" }), "image/webp");
  assert.strictEqual(imageType({ name: "Shot.JPG", type: "" }), "image/jpeg");
  assert.strictEqual(imageType({ name: "a.gif", type: "application/octet-stream" }), "image/gif");
  assert.isUndefined(imageType({ name: "a.png", type: "image/svg+xml" }));
  assert.isUndefined(imageType({ name: "a.bmp", type: "image/bmp" }));
  assert.isUndefined(imageType({ name: "notes", type: "" }));
});

it("fits an image within the largest edge without enlarging it", () => {
  assert.deepStrictEqual(fitWithin(4000, 1000, 2000), { width: 2000, height: 500 });
  assert.deepStrictEqual(fitWithin(900, 3000, 2000), { width: 600, height: 2000 });
  assert.deepStrictEqual(fitWithin(800, 600, 2000), { width: 800, height: 600 });
  assert.deepStrictEqual(fitWithin(9000, 1, 2000), { width: 2000, height: 1 });
});

it("tries a lossless encoding first and smaller JPEGs last", () => {
  const png = encodings(true);
  assert.deepStrictEqual(png[0], { scale: 1, type: "image/png" });
  assert.isTrue(encodings(false).every(({ type }) => type === "image/jpeg"));
  const jpegs = png.slice(1);
  assert.deepStrictEqual(jpegs, encodings(false));
  assert.deepStrictEqual(
    jpegs.map(({ scale }) => scale),
    jpegs.map(({ scale }) => scale).toSorted((a, b) => b - a),
  );
});

it("sends the bytes of a draft image and forgets only the images a turn sent", () => {
  const images = [image("first.png"), image("second.png")];
  const [first] = imageUploads(images);
  assert.deepStrictEqual(first, { name: "first.png", data: btoa("first.png") });
  assert.deepStrictEqual(unsentImages(images, [first!]), [images[1]!]);
  assert.strictEqual(unsentImages(images, undefined), images);
});

it("adds images up to the limit and reports the first refused file", async () => {
  const registry = AtomRegistry.make();
  const images = draftImages(thread);
  const problem = imageProblem(thread);
  await attachImages(
    registry,
    thread,
    [file("a.png"), file("notes.pdf", "x"), file("b.png")],
    prepare,
  );
  assert.deepStrictEqual(
    registry.get(images).map(({ name }) => name),
    ["a.png", "b.png"],
  );
  assert.strictEqual(registry.get(problem), "type");

  await attachImages(registry, thread, [file("c.png")], prepare);
  assert.isUndefined(registry.get(problem));

  const many = Array.from({ length: maxTurnImages }, (_, index) => file(index + ".png"));
  await attachImages(registry, thread, many, prepare);
  assert.strictEqual(registry.get(images).length, maxTurnImages);
  assert.strictEqual(registry.get(problem), "count");

  registry.set(images, registry.get(images).slice(1));
  await attachImages(registry, thread, [file("last.png")], prepare);
  assert.strictEqual(registry.get(images).at(-1)?.name, "last.png");
  assert.isUndefined(registry.get(problem));
});
