import {
  maxTurnImageBytes,
  maxTurnImages,
  turnImageTypes,
  type TurnImage,
  type TurnImageUpload,
} from "@rofoundry/contracts";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";

import type { DraftKey } from "./drafts.ts";

const DraftImage = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** A data URL, so the thumbnail and the sent bytes are the same string. */
  url: Schema.String,
});
export type DraftImage = typeof DraftImage.Type;
export type ImageProblem = "type" | "size" | "count" | "unreadable";

/** The largest file the composer tries to shrink. */
const maxSourceImageBytes = 50 * 1024 * 1024;
const maxEdge = 2000;
const jpegQualities = [0.92, 0.85, 0.78, 0.68];
const smallerScales = [0.75, 0.55];
const extensionTypes: Record<string, ImageType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};
type ImageType = TurnImage["mimeType"];
const isImageType = Schema.is(Schema.Literals(turnImageTypes));

/** The type of a file the composer accepts. A file without a type goes by its extension. */
export function imageType(file: { readonly name: string; readonly type: string }) {
  if (isImageType(file.type)) return file.type;
  if (file.type && file.type !== "application/octet-stream") return undefined;
  return extensionTypes[file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()];
}

/** The size that fits an image within a square of `edge` pixels, never enlarged. */
export function fitWithin(width: number, height: number, edge: number) {
  const ratio = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export const imageData = (image: DraftImage) => image.url.slice(image.url.indexOf(",") + 1);

export const imageUploads = (images: readonly DraftImage[]): TurnImageUpload[] =>
  images.map((image) => ({ name: image.name, data: imageData(image) }));

/** The draft images that a turn did not send. */
export function unsentImages(
  images: readonly DraftImage[],
  sent: readonly TurnImageUpload[] | undefined,
) {
  if (!sent?.length) return images;
  const data = new Set(sent.map((image) => image.data));
  return images.filter((image) => !data.has(imageData(image)));
}

const readUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(reader.error ?? new Error("Unreadable file"));
    reader.addEventListener("load", () =>
      typeof reader.result === "string" ? resolve(reader.result) : fail(),
    );
    reader.addEventListener("error", fail);
    reader.readAsDataURL(blob);
  });

interface Encoding {
  readonly scale: number;
  readonly type: "image/png" | "image/jpeg";
  readonly quality?: number;
}

/** The encodings to try in order: the least loss first. */
export const encodings = (keepPng: boolean): Encoding[] => [
  ...(keepPng ? [{ scale: 1, type: "image/png" } as const] : []),
  ...jpegQualities.map((quality) => ({ scale: 1, type: "image/jpeg", quality }) as const),
  ...smallerScales.map(
    (scale) => ({ scale, type: "image/jpeg", quality: jpegQualities.at(-1)! }) as const,
  ),
];

function encode(bitmap: ImageBitmap, { scale, type, quality }: Encoding) {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge * scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  if (type === "image/jpeg") {
    // JPEG has no transparency, so transparent pixels turn white instead of black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas.convertToBlob({ type, ...(quality !== undefined && { quality }) });
}

async function shrink(
  bitmap: ImageBitmap,
  [encoding, ...rest]: readonly Encoding[],
): Promise<Blob | undefined> {
  if (!encoding) return undefined;
  const blob = await encode(bitmap, encoding);
  return blob && blob.size <= maxTurnImageBytes ? blob : shrink(bitmap, rest);
}

const renamed = (name: string, type: string) =>
  type === "image/jpeg" && !/\.jpe?g$/i.test(name) ? name.replace(/\.[^.]*$/, "") + ".jpg" : name;

/**
 * Turns a file into a draft image. An image that is too large in pixels or
 * bytes is drawn smaller, as the provider would only scale it down again.
 */
export async function prepareImage(file: File): Promise<DraftImage | ImageProblem> {
  const type = imageType(file);
  if (!type) return "type";
  if (file.size > maxSourceImageBytes) return "size";
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const fits =
        file.size <= maxTurnImageBytes && Math.max(bitmap.width, bitmap.height) <= maxEdge;
      // A redrawn GIF loses its animation, so one that fits in bytes stays as it is.
      const keep = fits || (type === "image/gif" && file.size <= maxTurnImageBytes);
      const blob = keep ? file : await shrink(bitmap, encodings(type !== "image/jpeg"));
      if (!blob) return "size";
      return {
        id: crypto.randomUUID(),
        name: renamed(file.name || "image", blob.type || type),
        url: await readUrl(blob),
      };
    } finally {
      bitmap.close();
    }
  } catch {
    return "unreadable";
  }
}

const storeName = "images";
let opened: Promise<IDBDatabase | undefined> | undefined;
/** Draft images live in IndexedDB: a few screenshots would fill the local storage quota. */
const database = () =>
  (opened ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(undefined);
      return;
    }
    try {
      const request = indexedDB.open("rofoundry-draft-images", 1);
      request.addEventListener("upgradeneeded", () => request.result.createObjectStore(storeName));
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => resolve(undefined));
    } catch {
      resolve(undefined);
    }
  }));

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

/** The images attached to a thread's draft. They survive a restart like its text. */
export const draftImages = Atom.family((key: DraftKey) =>
  Atom.writable<readonly DraftImage[], readonly DraftImage[]>(
    (get) => {
      void load(key).then((saved) => {
        if (!saved.length) return;
        const current = Option.getOrElse(get.self<readonly DraftImage[]>(), () => []);
        const added = new Set(current.map((image) => image.id));
        get.setSelf([...saved.filter((image) => !added.has(image.id)), ...current]);
      });
      return [];
    },
    (ctx, images) => {
      ctx.setSelf(images);
      void save(key, images);
    },
  ).pipe(Atom.keepAlive),
);

/** Why the last attachment was refused, until the user dismisses it or attaches again. */
export const imageProblem = Atom.family((_key: DraftKey) =>
  Atom.make<ImageProblem | undefined>(undefined).pipe(Atom.keepAlive),
);

/** Adds files to a draft, up to the image limit. Reports the first file it refuses. */
export async function attachImages(
  registry: AtomRegistry.AtomRegistry,
  key: DraftKey,
  files: readonly File[],
  prepare: (file: File) => Promise<DraftImage | ImageProblem> = prepareImage,
) {
  const images = draftImages(key);
  const room = Math.max(0, maxTurnImages - registry.get(images).length);
  const prepared = await Promise.all(files.slice(0, room).map((file) => prepare(file)));
  let problem: ImageProblem | undefined;
  for (const image of prepared) {
    if (typeof image === "string") problem ??= image;
    // Another paste can fill the draft while these files are read.
    else if (registry.get(images).length < maxTurnImages)
      registry.set(images, [...registry.get(images), image]);
    else problem ??= "count";
  }
  registry.set(imageProblem(key), problem ?? (files.length > room ? "count" : undefined));
}
