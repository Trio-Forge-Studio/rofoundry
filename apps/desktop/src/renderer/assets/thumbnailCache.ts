import type { AssetSample } from "@rofoundry/contracts";
import { openDatabase } from "../indexedDb.ts";

export const modelThumbnailKey = ({
  generator,
  mime,
  sha256,
}: Pick<AssetSample, "generator" | "mime" | "sha256">) =>
  "model-2:" + generator + ":" + mime + ":" + sha256;
export const vfxThumbnailKey = (sha256: string) => "vfx-3:" + sha256;
export const imageThumbnailKey = (sha256: string) => "image-1:" + sha256;

const storeName = "snapshots";
// A community page adds up to twelve small pictures. The limit leaves room for many pages before
// they push out the models and effects, which take longer to draw again.
const limit = 2048;
let opened: Promise<IDBDatabase> | undefined;

const database = () =>
  (opened ??= openDatabase("rofoundry-asset-thumbnails", (db) =>
    db.createObjectStore(storeName).createIndex("saved", "saved"),
  ));

async function load(key: string) {
  const db = await database();
  const image = await new Promise<unknown>((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key);
    request.addEventListener("success", () => resolve(request.result?.image));
    request.addEventListener("error", () => reject(request.error));
  });
  if (typeof image !== "string" || !image.startsWith("data:image/webp;base64,")) return undefined;
  const check = new Image();
  check.src = image;
  await check.decode();
  return image;
}

async function save(key: string, image: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.addEventListener("complete", () => resolve());
    tx.addEventListener("abort", () => reject(tx.error));
    const store = tx.objectStore(storeName);
    store.put({ image, saved: Date.now() }, key);
    const count = store.count();
    count.addEventListener("success", () => {
      let excess = count.result - limit;
      if (excess <= 0) return;
      const oldest = store.index("saved").openKeyCursor();
      oldest.addEventListener("success", () => {
        const cursor = oldest.result;
        if (!cursor) return;
        store.delete(cursor.primaryKey);
        if (--excess > 0) cursor.continue();
      });
    });
  });
}

async function remove(key: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.addEventListener("complete", () => resolve());
    tx.addEventListener("abort", () => reject(tx.error));
    tx.objectStore(storeName).delete(key);
  });
}

let queue = Promise.resolve();
let writes = Promise.resolve();
const recent = new Map<string, string>();

function remember(key: string, image: string) {
  recent.set(key, image);
  if (recent.size > 32) recent.delete(recent.keys().next().value!);
  return image;
}

export async function readThumbnail(key: string) {
  const image = recent.get(key) ?? (await load(key).catch(() => undefined));
  return image && remember(key, image);
}

// Disk hits bypass the queue. Only one visible card at a time loads a source
// and uses WebGL, so a page of models cannot allocate a scene per card.
export async function cachedThumbnail(
  key: string,
  signal: AbortSignal,
  render: () => Promise<string>,
) {
  const saved = await readThumbnail(key);
  if (saved) return saved;
  const job = queue.then(async () => {
    signal.throwIfAborted();
    const completed = recent.get(key);
    if (completed) return completed;
    await new Promise<void>((resolve) => requestIdleCallback(() => resolve(), { timeout: 500 }));
    signal.throwIfAborted();
    const image = await render();
    if (!image.startsWith("data:image/webp;base64,")) throw new Error("Missing thumbnail");
    await save(key, image).catch(() => undefined);
    return remember(key, image);
  });
  queue = job.then(
    () => undefined,
    () => undefined,
  );
  return job;
}

const write = (job: () => Promise<void>) => (writes = writes.then(job).catch(() => undefined));

/** Keeps a copy of a picture that is already on screen. One copy at a time is drawn. */
export const keepThumbnail = (
  key: string,
  signal: AbortSignal,
  draw: () => Promise<string | undefined>,
) =>
  write(async () => {
    if (signal.aborted) return;
    const image = await draw();
    if (image) await save(key, image);
  });

/** Runs after the copies that are still being written, so none of them comes back. */
export const forgetThumbnail = (key: string) =>
  write(() => {
    recent.delete(key);
    return remove(key);
  });
