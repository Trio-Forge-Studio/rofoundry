import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import * as Path from "node:path";

import {
  maxTurnImageBytes,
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

/** Reads the image type from the first bytes, so a wrong label cannot reach a provider. */
export function imageType(bytes: Uint8Array): TurnImage["mimeType"] | undefined {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 12));
  const starts = (hex: string) => head.toString("hex").startsWith(hex);
  if (starts("89504e470d0a1a0a")) return "image/png";
  if (starts("ffd8ff")) return "image/jpeg";
  const text = head.toString("latin1");
  if (text.startsWith("GIF87a") || text.startsWith("GIF89a")) return "image/gif";
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return "image/webp";
  return undefined;
}

/**
 * Keeps the images of each thread's turns in the server's data folder. The server
 * owns the files, so their paths stay valid for a provider that runs beside it.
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
  const discard = (threadId: ThreadId, images: ReadonlyArray<TurnImage>) =>
    Effect.promise(() =>
      Promise.allSettled(
        images
          .flatMap(({ id }) => file(threadId, id) ?? [])
          .map((path) => rm(path, { force: true })),
      ),
    ).pipe(Effect.asVoid);
  const save = Effect.fn("TurnImages.save")(function* (
    threadId: ThreadId,
    uploads: ReadonlyArray<TurnImageUpload>,
  ) {
    const images: Array<TurnImage & { readonly bytes: Buffer }> = [];
    for (const { name, data } of uploads) {
      const bytes = Buffer.from(data, "base64");
      const mimeType = imageType(bytes);
      if (!mimeType) return yield* problem("Attach a PNG, JPEG, GIF or WebP image.");
      if (bytes.byteLength > maxTurnImageBytes)
        return yield* problem("An attached image is too large.");
      images.push({ id: `${randomUUID()}.${extensions[mimeType]}`, name, mimeType, bytes });
    }
    const stored = images.map(({ bytes: _bytes, ...image }) => image);
    yield* Effect.tryPromise({
      try: async () => {
        const directory = folder(threadId);
        if (!directory) throw new Error("Unexpected thread ID");
        await mkdir(directory, { recursive: true });
        await Promise.all(
          images.map(({ id, bytes }) => writeFile(Path.join(directory, id), bytes, { flag: "wx" })),
        );
      },
      catch: () => problem("Could not save the attached images."),
    }).pipe(Effect.tapError(() => discard(threadId, stored)));
    return stored;
  });
  const read = (threadId: ThreadId, id: string) =>
    Effect.tryPromise({
      try: async () => {
        const path = file(threadId, id);
        if (!path) throw unavailable();
        return (await readFile(path)).toString("base64");
      },
      catch: unavailable,
    });
  return { save, read, discard, path: file };
}

export type TurnImages = ReturnType<typeof make>;
