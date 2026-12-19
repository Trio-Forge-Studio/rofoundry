import "fake-indexeddb/auto";

import { assert, it, vi } from "@effect/vitest";
import {
  maxTurnImageBytes,
  maxTurnImages,
  maxTurnThumbnailBytes,
  ThreadId,
} from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import {
  attachImages,
  draftImages,
  encodings,
  fitWithin,
  imageProblem,
  imageType,
  imageUploads,
  prepareImage,
  shrink,
  unsentImages,
  type DraftImage,
  type Encoding,
  type Picture,
} from "./draftImages.ts";

const thread = () => ThreadId.make(crypto.randomUUID());
const image = (name: string): DraftImage => ({
  id: crypto.randomUUID(),
  name,
  url: "data:image/png;base64," + btoa(name),
  thumbnail: "data:image/webp;base64," + btoa("small " + name),
});
const file = (name: string, type = "image/png", content: BlobPart[] = [name]) =>
  new File(content, name, { type });
const prepare = async (source: File) =>
  source.type === "image/png" ? image(source.name) : ("type" as const);
const names = (images: readonly DraftImage[]) => images.map(({ name }) => name);

/** A decoded image whose encodings weigh what `weigh` says. It records each one it draws. */
function picture(weigh: (encoding: Encoding) => number, size = { width: 800, height: 600 }) {
  const drawn: Encoding[] = [];
  let closed = false;
  const decoded: Picture = {
    ...size,
    encode: async (encoding) => {
      drawn.push(encoding);
      return new Blob([new Uint8Array(weigh(encoding))], { type: encoding.type });
    },
    close: () => {
      closed = true;
    },
  };
  return { drawn, closed: () => closed, open: async () => decoded };
}
const light = (_encoding: Encoding) => 64;
const bytes = (url: string | undefined) => atob(url?.slice(url.indexOf(",") + 1) ?? "");
const jpegWithLocation = [
  new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]),
  "Exif\0\0GPS 48.85,2.35",
];

/** What the draft store holds for a key, read without the atoms. */
const saved = (key: string) =>
  new Promise<readonly DraftImage[] | undefined>((resolve, reject) => {
    const open = indexedDB.open("rofoundry-draft-images", 1);
    open.addEventListener("error", () => reject(new Error("The draft store did not open")));
    open.addEventListener("success", () => {
      const request = open.result.transaction("images").objectStore("images").get(key);
      request.addEventListener("success", () => {
        open.result.close();
        resolve(request.result);
      });
    });
  });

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
  assert.deepStrictEqual(png[0], { edge: 2000, type: "image/png" });
  assert.isTrue(encodings(false).every(({ type }) => type === "image/jpeg"));
  const jpegs = png.slice(1);
  assert.deepStrictEqual(jpegs, encodings(false));
  assert.deepStrictEqual(
    jpegs.map(({ edge, quality }) => [edge, quality]),
    jpegs
      .map(({ edge, quality }) => [edge, quality])
      .toSorted(([a, b], [c, d]) => c! - a! || d! - b!),
  );
});

it("stops at the first encoding that fits and gives up when none does", async () => {
  const ladder = encodings(true);
  // Each step down the ladder halves the bytes.
  const weigh = (encoding: Encoding) => 1000 / 2 ** ladder.indexOf(encoding);
  const { drawn, open } = picture(weigh);
  const decoded = await open();
  const blob = await shrink(decoded, ladder, 300);
  assert.strictEqual(blob?.size, 250);
  assert.deepStrictEqual(drawn, ladder.slice(0, 3));
  assert.strictEqual((await shrink(decoded, ladder, 1000))?.type, "image/png");
  assert.isUndefined(await shrink(decoded, ladder, 1));
  assert.isUndefined(await shrink(decoded, [], 1000));
});

it("redraws a photo, so its location data is never sent", async () => {
  const { drawn, closed, open } = picture(light);
  const source = file("beach.jpg", "image/jpeg", jpegWithLocation);
  const draft = await prepareImage(source, open);
  assert(typeof draft === "object");
  assert.strictEqual(draft.name, "beach.jpg");
  assert.isTrue(draft.url.startsWith("data:image/jpeg;base64,"));
  assert.notInclude(bytes(draft.url), "Exif");
  assert.isTrue(draft.thumbnail?.startsWith("data:image/webp;base64,"));
  assert.notInclude(bytes(draft.thumbnail), "Exif");
  // A photo is never drawn as a PNG, which would be several times its size.
  assert.deepStrictEqual(drawn[0], { edge: 2000, type: "image/jpeg", quality: 0.92 });
  assert.isTrue(closed());
});

it("names a redrawn image after its new type", async () => {
  const draw = async (source: File, weigh = light) => {
    const draft = await prepareImage(source, picture(weigh).open);
    assert(typeof draft === "object");
    return [draft.name, draft.url.slice(5, draft.url.indexOf(";"))];
  };
  assert.deepStrictEqual(await draw(file("shot.png")), ["shot.png", "image/png"]);
  assert.deepStrictEqual(await draw(file("wide.webp", "image/webp")), ["wide.png", "image/png"]);
  assert.deepStrictEqual(await draw(file("", "image/png")), ["image.png", "image/png"]);
  // A bitmap saved under a PNG name decodes, and leaves as a real PNG.
  assert.deepStrictEqual(await draw(file("icon.png", "image/png", ["BM bitmap bytes"])), [
    "icon.png",
    "image/png",
  ]);
  // A PNG that is too heavy becomes a JPEG.
  const heavyPng = ({ type }: Encoding) => (type === "image/png" ? maxTurnImageBytes + 1 : 64);
  assert.deepStrictEqual(await draw(file("scene.png"), heavyPng), ["scene.jpg", "image/jpeg"]);
});

it("keeps a GIF that fits as it is and redraws one that is too large", async () => {
  const gif = "GIF89a animation";
  const small = picture(light);
  const kept = await prepareImage(file("dance.png", "image/png", [gif]), small.open);
  assert(typeof kept === "object");
  // The bytes say GIF whatever the name says.
  assert.strictEqual(kept.name, "dance.gif");
  assert.strictEqual(kept.url, "data:image/gif;base64," + btoa(gif));
  assert.isTrue(small.drawn.every(({ type }) => type === "image/webp"));

  const huge = picture(light, { width: 12000, height: 400 });
  const still = await prepareImage(file("banner.gif", "image/gif", [gif]), huge.open);
  assert(typeof still === "object");
  assert.strictEqual(still.name, "banner.png");
  assert.isTrue(still.url.startsWith("data:image/png;base64,"));
});

it("refuses what it cannot send and goes without a thumbnail that is too heavy", async () => {
  const { open } = picture(light);
  assert.strictEqual(await prepareImage(file("notes.pdf", "application/pdf"), open), "type");
  assert.strictEqual(await prepareImage(file("icon.bmp", "image/bmp"), open), "type");
  const broken = () => Promise.reject(new Error("The source image could not be decoded"));
  assert.strictEqual(await prepareImage(file("notes.png"), broken), "unreadable");
  const heavy = picture(() => maxTurnImageBytes + 1);
  assert.strictEqual(await prepareImage(file("noise.png"), heavy.open), "size");
  assert.isTrue(heavy.closed());

  const heavyThumbnail = ({ type }: Encoding) =>
    type === "image/webp" ? maxTurnThumbnailBytes + 1 : 64;
  const draft = await prepareImage(file("noise.png"), picture(heavyThumbnail).open);
  assert(typeof draft === "object");
  assert.isUndefined(draft.thumbnail);
  assert.deepStrictEqual(imageUploads([draft]), [{ name: "noise.png", data: bytesOf(64) }]);
});
const bytesOf = (count: number) => btoa("\0".repeat(count));

it("sends the bytes of a draft image and forgets only the images a turn sent", () => {
  const images = [image("first.png"), image("second.png")];
  const [first] = imageUploads(images);
  assert.deepStrictEqual(first, {
    name: "first.png",
    data: btoa("first.png"),
    thumbnail: btoa("small first.png"),
  });
  assert.deepStrictEqual(unsentImages(images, [first!]), [images[1]!]);
  assert.strictEqual(unsentImages(images, undefined), images);
});

it("adds images up to the limit and reports the first refused file", async () => {
  const key = thread();
  const registry = AtomRegistry.make();
  const images = draftImages(key);
  const problem = imageProblem(key);
  await attachImages(
    registry,
    key,
    [file("a.png"), file("notes.pdf", "x"), file("b.png")],
    prepare,
  );
  assert.deepStrictEqual(names(registry.get(images)), ["a.png", "b.png"]);
  assert.strictEqual(registry.get(problem), "type");

  await attachImages(registry, key, [file("c.png")], prepare);
  assert.isUndefined(registry.get(problem));

  const many = Array.from({ length: maxTurnImages }, (_, index) => file(index + ".png"));
  await attachImages(registry, key, many, prepare);
  assert.strictEqual(registry.get(images).length, maxTurnImages);
  assert.strictEqual(registry.get(problem), "count");

  registry.set(images, registry.get(images).slice(1));
  await attachImages(registry, key, [file("last.png")], prepare);
  assert.strictEqual(registry.get(images).at(-1)?.name, "last.png");
  assert.isUndefined(registry.get(problem));
});

it("drops the limit message once the draft has room again", async () => {
  const key = thread();
  const registry = AtomRegistry.make();
  const images = draftImages(key);
  const problem = imageProblem(key);
  const many = Array.from({ length: maxTurnImages + 1 }, (_, index) => file(index + ".png"));
  await attachImages(registry, key, many, prepare);
  assert.strictEqual(registry.get(problem), "count");
  registry.set(images, registry.get(images).slice(1));
  assert.isUndefined(registry.get(problem));

  // Another refusal stays until the user dismisses it.
  await attachImages(registry, key, [file("notes.pdf", "x")], prepare);
  registry.set(images, registry.get(images).slice(1));
  assert.strictEqual(registry.get(problem), "type");
});

it("restores a draft's images after a restart and forgets a cleared draft", async () => {
  const key = thread();
  const first = [image("a.png"), image("b.png")];
  const before = AtomRegistry.make();
  assert.deepStrictEqual(before.get(draftImages(key)), []);
  before.set(draftImages(key), first);
  await vi.waitFor(async () => assert.deepStrictEqual(await saved(key), first));

  // A new registry is what a restarted app starts with.
  const after = AtomRegistry.make();
  assert.deepStrictEqual(after.get(draftImages(key)), []);
  await vi.waitFor(() => assert.deepStrictEqual(after.get(draftImages(key)), first));
  assert.deepStrictEqual(AtomRegistry.make().get(draftImages(thread())), []);

  after.set(draftImages(key), []);
  await vi.waitFor(async () => assert.isUndefined(await saved(key)));
});

it("keeps the saved images when another is attached before they load", async () => {
  const key = thread();
  const earlier = [image("a.png"), image("b.png")];
  const before = AtomRegistry.make();
  before.get(draftImages(key));
  before.set(draftImages(key), earlier);
  await vi.waitFor(async () => assert.deepStrictEqual(await saved(key), earlier));

  const after = AtomRegistry.make();
  const pasted = image("pasted.png");
  // The paste lands in the same tick that starts the load.
  await attachImages(after, key, [file("pasted.png")], async () => pasted);
  assert.deepStrictEqual(after.get(draftImages(key)), [pasted]);
  const all = [...earlier, pasted];
  await vi.waitFor(() => assert.deepStrictEqual(after.get(draftImages(key)), all));
  await vi.waitFor(async () => assert.deepStrictEqual(await saved(key), all));
  assert.deepStrictEqual(names((await saved(key)) ?? []), ["a.png", "b.png", "pasted.png"]);
});
