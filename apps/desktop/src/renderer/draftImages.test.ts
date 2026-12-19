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
  maxImagePixels,
  prepareImage,
  preparingImages,
  sendAfterImages,
  shrink,
  storedImage,
  unsentImages,
  type Decoder,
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
  let opened = 0;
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
  const decoder: Decoder = {
    measure: async () => size,
    open: async () => {
      opened++;
      return decoded;
    },
  };
  return { drawn, decoded, decoder, closed: () => closed, opened: () => opened };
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
  const { drawn, decoded } = picture(weigh);
  const fit = await shrink(decoded, ladder, 300);
  assert.strictEqual(fit?.blob.size, 250);
  assert.strictEqual(fit?.edge, 2000);
  assert.deepStrictEqual(drawn, ladder.slice(0, 3));
  assert.strictEqual((await shrink(decoded, ladder, 1000))?.blob.type, "image/png");
  assert.strictEqual((await shrink(decoded, ladder, 1000 / 2 ** 5))?.edge, 1500);
  assert.isUndefined(await shrink(decoded, ladder, 1));
  assert.isUndefined(await shrink(decoded, [], 1000));
});

it("redraws a photo, so its location data is never sent", async () => {
  const { drawn, closed, decoder } = picture(light);
  const source = file("beach.jpg", "image/jpeg", jpegWithLocation);
  const draft = await prepareImage(source, decoder);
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
    const draft = await prepareImage(source, picture(weigh).decoder);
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
  const kept = await prepareImage(file("dance.png", "image/png", [gif]), small.decoder);
  assert(typeof kept === "object");
  // The bytes say GIF whatever the name says.
  assert.strictEqual(kept.name, "dance.gif");
  assert.strictEqual(kept.url, "data:image/gif;base64," + btoa(gif));
  assert.isTrue(small.drawn.every(({ type }) => type === "image/webp"));

  const huge = picture(light, { width: 12000, height: 400 });
  const still = await prepareImage(file("banner.gif", "image/gif", [gif]), huge.decoder);
  assert(typeof still === "object");
  assert.strictEqual(still.name, "banner.png");
  assert.isTrue(still.url.startsWith("data:image/png;base64,"));
});

it("refuses what it cannot send and goes without a thumbnail that is too heavy", async () => {
  const { decoder } = picture(light);
  assert.strictEqual(await prepareImage(file("notes.pdf", "application/pdf"), decoder), "type");
  assert.strictEqual(await prepareImage(file("icon.bmp", "image/bmp"), decoder), "type");
  const fail = () => Promise.reject(new Error("The source image could not be decoded"));
  assert.strictEqual(
    await prepareImage(file("notes.png"), { ...decoder, measure: fail }),
    "unreadable",
  );
  assert.strictEqual(
    await prepareImage(file("half.png"), { ...decoder, open: fail }),
    "unreadable",
  );
  const heavy = picture(() => maxTurnImageBytes + 1);
  assert.strictEqual(await prepareImage(file("noise.png"), heavy.decoder), "size");
  assert.isTrue(heavy.closed());

  const heavyThumbnail = ({ type }: Encoding) =>
    type === "image/webp" ? maxTurnThumbnailBytes + 1 : 64;
  const draft = await prepareImage(file("noise.png"), picture(heavyThumbnail).decoder);
  assert(typeof draft === "object");
  assert.isUndefined(draft.thumbnail);
  assert.deepStrictEqual(imageUploads([draft]), [
    { name: "noise.png", data: bytesOf(64), width: 800, height: 600 },
  ]);
});

it("refuses an image over the pixel budget before it decodes it", async () => {
  // 10000 by 5000 is the budget of 50 megapixels to the pixel.
  assert.strictEqual(10000 * 5000, maxImagePixels);
  const within = picture(light, { width: 10000, height: 5000 });
  assert(typeof (await prepareImage(file("wall.png"), within.decoder)) === "object");
  assert.strictEqual(within.opened(), 1);

  const over = picture(light, { width: 10000, height: 5001 });
  assert.strictEqual(await prepareImage(file("mural.png"), over.decoder), "pixels");
  assert.strictEqual(over.opened(), 0);
});

it("states the size of the image it sends, for the box the timeline keeps", async () => {
  const size = async (weigh: (encoding: Encoding) => number, source = file("map.png")) => {
    const draft = await prepareImage(source, picture(weigh, { width: 4000, height: 1000 }).decoder);
    assert(typeof draft === "object");
    return [draft.width, draft.height];
  };
  assert.deepStrictEqual(await size(light), [2000, 500]);
  // Only the smallest step of the ladder fits.
  const lastStep = ({ edge }: Encoding) => (edge > 1100 ? maxTurnImageBytes + 1 : 64);
  assert.deepStrictEqual(await size(lastStep), [1100, 275]);
  const gif = picture(light, { width: 300, height: 200 }).decoder;
  const kept = await prepareImage(file("dance.gif", "image/gif", ["GIF89a animation"]), gif);
  assert(typeof kept === "object");
  assert.deepStrictEqual([kept.width, kept.height], [300, 200]);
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

it("prepares one image at a time across every draft, in the order given", async () => {
  const registry = AtomRegistry.make();
  const [first, second] = [thread(), thread()];
  let running = 0;
  let most = 0;
  const started: string[] = [];
  const slow = async (source: File) => {
    started.push(source.name);
    most = Math.max(most, ++running);
    // The first files take the longest, so files prepared together would finish in reverse.
    await new Promise((resolve) => setTimeout(resolve, source.name < "c" ? 15 : 1));
    running--;
    return source.name === "bad.png" ? ("unreadable" as const) : image(source.name);
  };
  const batches = [
    attachImages(registry, first, [file("a.png"), file("b.png"), file("c.png")], slow),
    attachImages(registry, second, [file("x.png"), file("bad.png"), file("y.png")], slow),
    attachImages(registry, first, [file("d.png")], slow),
  ];
  // Every accepted file has a tile in its composer until it is in the draft.
  assert.deepStrictEqual(
    [first, second].map((key) => registry.get(preparingImages(key))),
    [4, 3],
  );
  await Promise.all(batches);
  assert.strictEqual(most, 1);
  assert.deepStrictEqual(started, [
    "a.png",
    "b.png",
    "c.png",
    "x.png",
    "bad.png",
    "y.png",
    "d.png",
  ]);
  assert.deepStrictEqual(names(registry.get(draftImages(first))), [
    "a.png",
    "b.png",
    "c.png",
    "d.png",
  ]);
  assert.deepStrictEqual(names(registry.get(draftImages(second))), ["x.png", "y.png"]);
  assert.deepStrictEqual(
    [first, second].map((key) => registry.get(preparingImages(key))),
    [0, 0],
  );
  assert.deepStrictEqual(
    [first, second].map((key) => registry.get(imageProblem(key))),
    [undefined, "unreadable"],
  );
});

it("counts the images on their way toward the limit", async () => {
  const key = thread();
  const registry = AtomRegistry.make();
  const five = () => Array.from({ length: 5 }, (_, index) => file(index + ".png"));
  const batches = [
    attachImages(registry, key, five(), prepare),
    attachImages(registry, key, five(), prepare),
  ];
  assert.strictEqual(registry.get(preparingImages(key)), maxTurnImages);
  await Promise.all(batches);
  assert.strictEqual(registry.get(draftImages(key)).length, maxTurnImages);
  assert.strictEqual(registry.get(imageProblem(key)), "count");
});

it("holds a send until the images being prepared are in the draft", async () => {
  const key = thread();
  const registry = AtomRegistry.make();
  const sent: string[][] = [];
  const send = () => sent.push(names(registry.get(draftImages(key))));
  assert.isFalse(sendAfterImages(registry, key, send));

  let finish: ((image: DraftImage) => void) | undefined;
  const slow = () => new Promise<DraftImage>((resolve) => (finish = resolve));
  const attached = attachImages(registry, key, [file("late.png")], slow);
  // The user presses Enter twice while the image is prepared.
  assert.isTrue(sendAfterImages(registry, key, send));
  assert.isTrue(sendAfterImages(registry, key, send));
  await vi.waitFor(() => assert.isDefined(finish));
  assert.deepStrictEqual(sent, []);
  finish?.(image("late.png"));
  await attached;
  // One message leaves, with the image.
  assert.deepStrictEqual(sent, [["late.png"]]);
  assert.isFalse(sendAfterImages(registry, key, send));
});

it("drops a waiting send when an image is refused", async () => {
  const key = thread();
  const registry = AtomRegistry.make();
  let sends = 0;
  const attached = attachImages(registry, key, [file("notes.pdf", "x"), file("ok.png")], prepare);
  assert.isTrue(sendAfterImages(registry, key, () => sends++));
  await attached;
  assert.strictEqual(sends, 0);
  assert.strictEqual(registry.get(imageProblem(key)), "type");
  assert.deepStrictEqual(names(registry.get(draftImages(key))), ["ok.png"]);
  // The next attachment does not send the message the user gave up on.
  await attachImages(registry, key, [file("more.png")], prepare);
  assert.strictEqual(sends, 0);
});

it("keeps a refusal and drops a waiting send when a clean batch overlaps it", async () => {
  const key = thread();
  const registry = AtomRegistry.make();
  let sends = 0;
  const refusing = attachImages(registry, key, [file("notes.pdf", "x"), file("a.png")], prepare);
  // The second batch is attached while the first is still being prepared.
  const clean = attachImages(registry, key, [file("b.png"), file("c.png")], prepare);
  assert.isTrue(sendAfterImages(registry, key, () => sends++));
  await refusing;
  assert.strictEqual(registry.get(imageProblem(key)), "type");
  await clean;
  assert.deepStrictEqual(names(registry.get(draftImages(key))), ["a.png", "b.png", "c.png"]);
  assert.strictEqual(registry.get(imageProblem(key)), "type");
  assert.strictEqual(sends, 0);

  // The next attachment starts afresh: its own outcome replaces the old refusal.
  await attachImages(registry, key, [file("d.png")], prepare);
  assert.isUndefined(registry.get(imageProblem(key)));
  assert.strictEqual(sends, 0);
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

it("a stored image goes back into a draft, without a small copy that is too large to send", () => {
  const stored = { id: "a".repeat(64) + ".png", name: "bug.png", mimeType: "image/png" } as const;
  const url = "data:image/png;base64," + btoa("bug");
  const small = "data:image/webp;base64," + btoa("small");
  const kept = storedImage(stored, url, small);
  assert.deepStrictEqual({ ...kept, id: "" }, { id: "", name: "bug.png", url, thumbnail: small });
  assert.deepStrictEqual(imageUploads([kept]), [
    { name: "bug.png", data: btoa("bug"), thumbnail: btoa("small") },
  ]);
  // An image stored without a thumbnail is served in its place.
  const large = "data:image/png;base64," + "A".repeat(200 * 1024);
  assert.isUndefined(storedImage(stored, large, large).thumbnail);
});
