import {
  maxTurnImageBytes,
  maxTurnImages,
  maxTurnThumbnailBytes,
  turnImageType,
  turnImageTypes,
  type TurnImage,
  type TurnImageUpload,
} from "@rofoundry/contracts";
import * as Option from "effect/Option";
import { openDatabase } from "./indexedDb.ts";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";

import type { DraftKey } from "./drafts.ts";

const DraftImage = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** The image to send, as a data URL. */
  url: Schema.String,
  /** A small copy for the composer and the timeline, as a data URL. */
  thumbnail: Schema.optionalKey(Schema.String),
  /** The pixel size of the image to send. */
  width: Schema.optionalKey(Schema.Int),
  height: Schema.optionalKey(Schema.Int),
});
export type DraftImage = typeof DraftImage.Type;
export type ImageProblem = "type" | "size" | "pixels" | "count" | "unreadable" | "fileCount";

/** The largest file the composer tries to shrink. */
const maxSourceImageBytes = 50 * 1024 * 1024;
/**
 * The most pixels the composer decodes. A decoded image takes four bytes a
 * pixel, and decoding one of 48 megapixels peaks above 600 MB. 50 megapixels
 * covers the full resolution of a phone camera and an 8K screenshot.
 */
export const maxImagePixels = 50_000_000;
const maxEdge = 2000;
const jpegQualities = [0.92, 0.85, 0.78, 0.68];
const smallerEdges = [1500, 1100];
type ImageType = TurnImage["mimeType"];
const extensions = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
} as const satisfies Record<ImageType, string>;
const extensionTypes: Record<string, ImageType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};
const isImageType = Schema.is(Schema.Literals(turnImageTypes));
const extension = (name: string) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/** The type of a file the composer accepts. A file without a type goes by its extension. */
export function imageType(file: { readonly name: string; readonly type: string }) {
  if (isImageType(file.type)) return file.type;
  if (file.type && file.type !== "application/octet-stream") return undefined;
  return extensionTypes[extension(file.name)];
}

/** The size that fits an image within a square of `edge` pixels, never enlarged. */
export function fitWithin(width: number, height: number, edge: number) {
  const ratio = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

const base64 = (url: string | undefined) => url?.slice(url.indexOf(",") + 1);

export const imageUploads = (images: readonly DraftImage[]): TurnImageUpload[] =>
  images.map(({ name, url, thumbnail, width, height }) => ({
    name,
    data: base64(url)!,
    ...(thumbnail && { thumbnail: base64(thumbnail)! }),
    ...(width && height && { width, height }),
  }));

/**
 * A stored image as a draft holds it, from its data URLs. An image stored without a small copy
 * stands in for it, and is too large to send as one, so the draft keeps none.
 */
export function storedImage(image: TurnImage, url: string, thumbnail: string): DraftImage {
  const small = base64(thumbnail)!.length <= Math.ceil(maxTurnThumbnailBytes / 3) * 4;
  const { name, width, height } = image;
  return {
    id: crypto.randomUUID(),
    name,
    url,
    ...(small && { thumbnail }),
    ...(width && height && { width, height }),
  };
}

/** The draft images that a turn did not send. */
export function unsentImages(
  images: readonly DraftImage[],
  sent: readonly TurnImageUpload[] | undefined,
) {
  if (!sent?.length) return images;
  const data = new Set(sent.map((image) => image.data));
  return images.filter((image) => !data.has(base64(image.url)!));
}

async function dataUrl(blob: Blob, type = blob.type) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += 0x8000)
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 0x8000)));
  return `data:${type};base64,${btoa(chunks.join(""))}`;
}

export interface Encoding {
  /** The image is drawn to fit a square of this many pixels. */
  readonly edge: number;
  readonly type: "image/png" | "image/jpeg" | "image/webp";
  readonly quality?: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

/** A decoded image that can be drawn again at another size and in another format. */
export interface Picture extends Size {
  readonly encode: (encoding: Encoding) => Promise<Blob | undefined>;
  readonly close: () => void;
}

export interface Decoder {
  /** The pixel size of an image, read without decoding its pixels. */
  readonly measure: (file: Blob) => Promise<Size>;
  readonly open: (file: Blob) => Promise<Picture>;
}

/** The encodings to try in order: the least loss first. */
export const encodings = (keepPng: boolean): Encoding[] => [
  ...(keepPng ? [{ edge: maxEdge, type: "image/png" } as const] : []),
  ...jpegQualities.map((quality) => ({ edge: maxEdge, type: "image/jpeg", quality }) as const),
  ...smallerEdges.map(
    (edge) => ({ edge, type: "image/jpeg", quality: jpegQualities.at(-1)! }) as const,
  ),
];

/** WebP keeps the transparency of an icon, which shows on either theme. */
const thumbnails: Encoding[] = [
  { edge: 512, type: "image/webp", quality: 0.8 },
  { edge: 512, type: "image/webp", quality: 0.5 },
  { edge: 256, type: "image/webp", quality: 0.5 },
];

/** The first encoding of a picture that fits in `limit` bytes. */
export async function shrink(
  picture: Pick<Picture, "encode">,
  [encoding, ...rest]: readonly Encoding[],
  limit: number,
): Promise<{ readonly blob: Blob; readonly edge: number } | undefined> {
  if (!encoding) return undefined;
  const blob = await picture.encode(encoding);
  return blob && blob.size <= limit ? { blob, edge: encoding.edge } : shrink(picture, rest, limit);
}

/** An animated PNG has an `acTL` chunk before its first `IDAT` chunk. */
function isAnimatedPng(png: Uint8Array<ArrayBuffer>) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let chunk = 8; chunk + 8 <= png.length; chunk += view.getUint32(chunk) + 12) {
    const name = view.getUint32(chunk + 4);
    if (name === 0x61_63_54_4c) return true;
    if (name === 0x49_44_41_54) return false;
  }
  return false;
}

/** An image element reads the size from the file's header and decodes nothing until it is shown. */
const measure = (file: Blob) =>
  new Promise<Size>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.addEventListener("load", () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    });
    image.addEventListener("error", () => {
      URL.revokeObjectURL(url);
      reject(new Error("Unreadable image"));
    });
    image.src = url;
  });

/** Decodes a file as the browser shows it: a photo is turned the way its camera held it. */
async function open(file: Blob): Promise<Picture> {
  const bitmap = await createImageBitmap(file);
  return {
    width: bitmap.width,
    height: bitmap.height,
    close: () => bitmap.close(),
    encode({ edge, type, quality }) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, edge);
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (!context) return Promise.resolve(undefined);
      if (type === "image/jpeg") {
        // JPEG has no transparency, so transparent pixels turn white instead of black.
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(bitmap, 0, 0, width, height);
      return canvas.convertToBlob({ type, ...(quality !== undefined && { quality }) });
    },
  };
}

/**
 * A small WebP copy of a PNG, as a data URL. An animated PNG has none, since drawing it would stop
 * its animation.
 */
export async function smallCopy(png: Uint8Array<ArrayBuffer>) {
  if (isAnimatedPng(png)) return undefined;
  const picture = await open(new Blob([png], { type: "image/png" }));
  try {
    const small = await shrink(picture, thumbnails, maxTurnThumbnailBytes);
    return small && (await dataUrl(small.blob));
  } finally {
    picture.close();
  }
}

/** A name whose extension says what the bytes are. */
function renamed(name: string, type: string) {
  if (!isImageType(type) || extensionTypes[extension(name)] === type) return name;
  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}.${extensions[type]}`;
}

/**
 * Turns a file into a draft image. The image is drawn again, at most 2000 pixels
 * wide or high, so nothing but its pixels is sent: a photo leaves its location
 * and camera data behind, and a file with the wrong extension becomes a real
 * PNG. A GIF that fits stays as it is, since drawing it would stop its animation.
 */
export async function prepareImage(
  file: File,
  decoder: Decoder = { measure, open },
): Promise<DraftImage | ImageProblem> {
  if (!imageType(file)) return "type";
  if (file.size > maxSourceImageBytes) return "size";
  try {
    const actual = turnImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
    const size = await decoder.measure(file);
    if (size.width * size.height > maxImagePixels) return "pixels";
    const picture = await decoder.open(file);
    try {
      const animated =
        actual === "image/gif" &&
        file.size <= maxTurnImageBytes &&
        Math.max(picture.width, picture.height) <= maxEdge;
      const sent = animated
        ? { blob: file, edge: maxEdge }
        : await shrink(picture, encodings(actual !== "image/jpeg"), maxTurnImageBytes);
      if (!sent) return "size";
      const type = animated ? actual : sent.blob.type;
      const small = await shrink(picture, thumbnails, maxTurnThumbnailBytes);
      return {
        id: crypto.randomUUID(),
        name: renamed(file.name || "image", type),
        url: await dataUrl(sent.blob, type),
        ...(small && { thumbnail: await dataUrl(small.blob) }),
        ...fitWithin(picture.width, picture.height, sent.edge),
      };
    } finally {
      picture.close();
    }
  } catch {
    return "unreadable";
  }
}

const storeName = "images";
let opened: Promise<IDBDatabase | undefined> | undefined;
/** Draft images live in IndexedDB: a few screenshots would fill the local storage quota. */
const database = () =>
  (opened ??= openDatabase("rofoundry-draft-images", (db) => db.createObjectStore(storeName)).catch(
    () => undefined,
  ));

const decodeSaved = Schema.decodeUnknownOption(Schema.Array(DraftImage));

async function load(key: DraftKey): Promise<readonly DraftImage[]> {
  const db = await database();
  if (!db) return [];
  return new Promise((resolve) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key);
    request.addEventListener("success", () =>
      resolve(Option.getOrElse(decodeSaved(request.result), () => [])),
    );
    request.addEventListener("error", () => resolve([]));
  });
}

async function save(key: DraftKey, images: readonly DraftImage[]) {
  const db = await database();
  if (!db) return;
  try {
    const store = db.transaction(storeName, "readwrite").objectStore(storeName);
    if (images.length) store.put(images, key);
    else store.delete(key);
  } catch {
    // The images stay in memory for this session.
  }
}

/** Removes the images saved for every draft of these projects and threads. */
export async function forgetDraftImages(ids: readonly string[]) {
  const db = await database();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(storeName, "readwrite");
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => resolve());
    const store = transaction.objectStore(storeName);
    const keys = store.getAllKeys();
    keys.addEventListener("success", () => {
      for (const key of keys.result)
        if (typeof key === "string" && ids.some((id) => key.includes(id))) store.delete(key);
    });
  });
}

/** Why the last attachment was refused, until the user dismisses it or attaches again. */
export const imageProblem = Atom.family((_key: DraftKey) =>
  Atom.make<ImageProblem | undefined>(undefined).pipe(Atom.keepAlive),
);

/** The images attached to a thread's draft. They survive a restart like its text. */
export const draftImages = Atom.family((key: DraftKey) =>
  Atom.writable<readonly DraftImage[], readonly DraftImage[]>(
    (get) => {
      void load(key).then((saved) => {
        const current = Option.getOrElse(get.self<readonly DraftImage[]>(), () => []);
        const added = new Set(current.map((image) => image.id));
        const earlier = saved.filter((image) => !added.has(image.id));
        if (!earlier.length) return;
        const images = [...earlier, ...current].slice(0, maxTurnImages);
        get.setSelf(images);
        // An image attached before the saved ones loaded has replaced them on disk.
        if (current.length) void save(key, images);
      });
      return [];
    },
    (ctx, images) => {
      ctx.setSelf(images);
      void save(key, images);
      const problem = imageProblem(key);
      if (images.length < maxTurnImages && ctx.get(problem) === "count")
        ctx.set(problem, undefined);
    },
  ).pipe(Atom.keepAlive),
);

/** How many images of a draft are still being prepared. The composer shows a tile for each. */
export const preparingImages = Atom.family((_key: DraftKey) => Atom.make(0).pipe(Atom.keepAlive));

let last: Promise<unknown> = Promise.resolve();
/** Runs the tasks one after another, so only one image is decoded at a time in the whole app. */
function inTurn<A>(task: () => Promise<A>) {
  const result = last.then(task, task);
  last = result.catch(() => undefined);
  return result;
}

/** The sends that wait for the images of their draft. */
const sends = new Map<DraftKey, () => void>();

/**
 * Holds a send back while images of the draft are being prepared, so they leave
 * with the message. Returns whether it did. The send runs once they are in the
 * draft. It is dropped when one of them is refused, which the user must see first.
 */
export function sendAfterImages(
  registry: AtomRegistry.AtomRegistry,
  key: DraftKey,
  send: () => void,
) {
  if (!registry.get(preparingImages(key))) return false;
  // A second press while the first one waits must not send twice.
  if (!sends.has(key)) sends.set(key, send);
  return true;
}

/**
 * Adds files to a draft, up to the image limit, in the order given. Reports the
 * first file it refuses.
 */
export async function attachImages(
  registry: AtomRegistry.AtomRegistry,
  key: DraftKey,
  files: readonly File[],
  prepare: (file: File) => Promise<DraftImage | ImageProblem> = prepareImage,
) {
  const images = draftImages(key);
  const preparing = preparingImages(key);
  // The images on their way count, so two pastes in a row cannot pass the limit.
  const room = Math.max(0, maxTurnImages - registry.get(images).length - registry.get(preparing));
  const taken = files.slice(0, room);
  // With nothing on its way, these files start afresh and the last refusal goes.
  if (!registry.get(preparing)) registry.set(imageProblem(key), undefined);
  registry.set(preparing, registry.get(preparing) + taken.length);
  const refused = await Promise.all(
    taken.map((file) =>
      inTurn(async () => {
        const image = await prepare(file).catch(() => "unreadable" as const);
        if (typeof image !== "string") registry.set(images, [...registry.get(images), image]);
        registry.set(preparing, registry.get(preparing) - 1);
        return typeof image === "string" ? image : undefined;
      }),
    ),
  );
  // Batches that overlap end in turn. One without a refusal keeps the refusal of another.
  const problem =
    refused.find(Boolean) ??
    (files.length > room ? "count" : undefined) ??
    registry.get(imageProblem(key));
  registry.set(imageProblem(key), problem);
  if (registry.get(preparing)) return;
  const send = sends.get(key);
  sends.delete(key);
  if (!problem) send?.();
}
