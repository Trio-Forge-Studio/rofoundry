import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import * as Path from "node:path";

import {
  maxTurnImageBytes,
  maxTurnThumbnailBytes,
  turnImageType,
  type ThreadId,
  type TurnImage,
  type TurnImageUpload,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";

import { problem } from "./Conversation.ts";

const extensions = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
} as const satisfies Record<TurnImage["mimeType"], string>;

/** The small copy of a stored image sits beside it. */
const thumbnailOf = (path: string) => path.slice(0, path.lastIndexOf(".")) + ".thumb";

/** Writes a file once. A file with this name already holds the same bytes. */
async function put(path: string, bytes: Buffer) {
  if (await stat(path).then(Boolean, () => false)) return;
  // A crash while writing must not leave half an image under its final name.
  const partial = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(partial, bytes);
    await rename(partial, path);
  } finally {
    await rm(partial, { force: true });
  }
}

/**
 * Keeps the images of each thread's turns in the server's data folder. The server
 * owns the files, so their paths stay valid for a provider that runs beside it.
 * A file is named by the hash of its bytes, so a thread stores an image once
 * however often it is sent. Nothing removes a file: a refused turn's image may
 * belong to an earlier turn, and the folder goes when its thread does.
 */
export function make(dataDirectory: string) {
  const root = Path.resolve(dataDirectory, "attachments");
  const folder = (threadId: ThreadId) => {
    const path = Path.resolve(root, threadId);
    return Path.dirname(path) === root ? path : undefined;
  };
  const file = (threadId: ThreadId, id: string) => {
    const directory = folder(threadId);
    const path = directory && Path.resolve(directory, id);
    return path && Path.dirname(path) === directory ? path : undefined;
  };
  const unavailable = () => problem("This image is no longer available.");
  const save = Effect.fn("TurnImages.save")(function* (
    threadId: ThreadId,
    uploads: ReadonlyArray<TurnImageUpload>,
  ) {
    const images = new Map<string, TurnImage & { bytes: Buffer; small: Buffer | undefined }>();
    for (const { name, data, thumbnail, width, height } of uploads) {
      const bytes = Buffer.from(data, "base64");
      const mimeType = turnImageType(bytes);
      if (!mimeType) return yield* problem("Attach a PNG, JPEG, GIF or WebP image.");
      if (bytes.byteLength > maxTurnImageBytes)
        return yield* problem("An attached image is too large.");
      const id = `${createHash("sha256").update(bytes).digest("hex")}.${extensions[mimeType]}`;
      const small = thumbnail ? Buffer.from(thumbnail, "base64") : undefined;
      // The thumbnail only saves the timeline a download, so a bad one is left out.
      const shown = small && small.byteLength <= maxTurnThumbnailBytes && turnImageType(small);
      // The same image attached twice is sent once.
      if (!images.has(id))
        images.set(id, {
          id,
          name,
          mimeType,
          ...(width && height && { width, height }),
          bytes,
          small: shown ? small : undefined,
        });
    }
    yield* Effect.tryPromise({
      try: async () => {
        const directory = folder(threadId);
        if (!directory) throw new Error("Unexpected thread ID");
        await mkdir(directory, { recursive: true });
        await Promise.all(
          [...images.values()].map(({ id, bytes, small }) => {
            const path = Path.join(directory, id);
            return Promise.all([put(path, bytes), small && put(thumbnailOf(path), small)]);
          }),
        );
      },
      catch: () => problem("Could not save the attached images."),
    });
    return [...images.values()].map(({ bytes: _bytes, small: _small, ...image }) => image);
  });
  const bytes = (threadId: ThreadId, id: string, thumbnail: boolean) =>
    Effect.tryPromise({
      try: async () => {
        const path = file(threadId, id);
        if (!path) throw unavailable();
        // An image stored without a thumbnail stands in for it.
        return thumbnail
          ? await readFile(thumbnailOf(path)).catch(() => readFile(path))
          : await readFile(path);
      },
      catch: unavailable,
    });
  return {
    save,
    path: file,
    /** The base64 of a stored image, as a provider takes it. */
    read: (threadId: ThreadId, id: string) =>
      bytes(threadId, id, false).pipe(Effect.map((image) => image.toString("base64"))),
    /** A stored image, or its thumbnail, as a data URL that a page can show. */
    url: (threadId: ThreadId, id: string, thumbnail = false) =>
      bytes(threadId, id, thumbnail).pipe(
        Effect.map(
          (image) =>
            `data:${turnImageType(image) ?? "application/octet-stream"};base64,${image.toString("base64")}`,
        ),
      ),
  };
}

export type TurnImages = ReturnType<typeof make>;
