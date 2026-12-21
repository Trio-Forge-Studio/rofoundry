import { referenceKinds } from "@rofoundry/contracts/cloud";
import { Schema } from "effect";
import { libraryKey } from "./assetKeys.ts";
import { NativeVfx, rbxmMime, isRbxmContainer } from "@rofoundry/contracts/community";

const origin = "https://intelfy.co";
const pageSize = 50;
const week = 7 * 86400_000;
type Kind = (typeof referenceKinds)[number];
type Catalog = Pick<D1Database, "prepare" | "batch">;
type RequestPage = (url: string, init: RequestInit) => Promise<Response>;
const text = Schema.NonEmptyString.check(Schema.isMaxLength(1024));
const thumbnails = Schema.Struct({
  images: Schema.Array(
    Schema.Struct({
      title: Schema.optionalKey(text),
      genre: Schema.optionalKey(text),
      game: Schema.optionalKey(Schema.Struct({ name: text, genre: text })),
      url: text,
    }),
  ),
});
const effects = Schema.Struct({
  total: Schema.Int,
  results: Schema.Array(
    Schema.Struct({
      id: Schema.Int,
      name: text,
      family: text,
      usage: text,
      hue: text,
      pack: text,
    }),
  ),
});
const genres = Schema.Struct({ genres: Schema.NonEmptyArray(Schema.Struct({ genre: text })) });

function preview(value: string) {
  const url = new URL(value, origin);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.origin !== origin && url.origin !== "https://tr.rbxcdn.com")
  )
    throw new Error("Unexpected preview host");
  return url.href;
}

async function page(kind: Kind, offset: number, get: (path: string) => Promise<Response>) {
  if (kind === "vfx") {
    const response = await get("/api/vfx/v1/search?limit=" + pageSize + "&offset=" + offset);
    const { total, results } = Schema.decodeUnknownSync(effects)(await response.json());
    const next = offset + results.length;
    return {
      items: results.map((effect) => ({
        url: origin + "/api/vfx/v1/effects/" + effect.id,
        title: effect.name,
        tags: [effect.pack, effect.family, effect.hue, effect.usage].join(" "),
      })),
      next: next < total ? next : 0,
    };
  }
  const list = await get("/api/public/roblox/genres");
  const { genres: available } = Schema.decodeUnknownSync(genres)(await list.json());
  const genre = available[offset % available.length]!.genre;
  const response = await get(
    "/api/public/roblox/thumbnails?limit=100&genre=" + encodeURIComponent(genre),
  );
  const { images } = Schema.decodeUnknownSync(thumbnails)(await response.json());
  return {
    items: images.map((image) => ({
      url: preview(image.url),
      title: image.title ?? image.game?.name ?? genre,
      tags: image.genre ?? image.game?.genre ?? genre,
    })),
    next: (offset + 1) % available.length,
  };
}

async function sync(db: Catalog, kind: Kind, now: number, get: (url: string) => Promise<Response>) {
  const cursor = await db
    .prepare("SELECT position,due FROM crawl WHERE kind=?")
    .bind(kind)
    .first<{ position: number; due: number }>();
  if (cursor && cursor.due > now) return;
  const offset = cursor?.position ?? 0;
  const checkpoint = (position: number, due: number) =>
    db
      .prepare("INSERT OR REPLACE INTO crawl(kind,position,due) VALUES(?,?,?)")
      .bind(kind, position, due);
  const { items, next } = await page(kind, offset, get);
  if (!items.length) throw new Error("Empty " + kind + " page");
  await db.batch([
    db
      .prepare(`INSERT INTO reference(kind,url,title,tags,observed)
      SELECT ?,json_extract(value,'$.url'),json_extract(value,'$.title'),json_extract(value,'$.tags'),?
      FROM json_each(?) WHERE true ON CONFLICT(kind,url) DO UPDATE SET
        title=excluded.title,tags=excluded.tags,observed=excluded.observed`)
      .bind(kind, now, JSON.stringify(items)),
    checkpoint(next, next ? now : now + week),
  ]);
}

type Bucket = {
  head: (key: string) => Promise<{ size: number } | null>;
  put: (
    key: string,
    data: Uint8Array<ArrayBuffer>,
    options: {
      onlyIf: { etagDoesNotMatch: string };
      customMetadata: Record<string, string>;
      httpMetadata: { contentType: string };
    },
  ) => Promise<unknown>;
};
type Source = {
  url: string;
  title: string;
  tags: string;
  contributionId: string | null;
  modelId: string | null;
};
const batch = { thumbnail: 2, vfx: 3 };
const assetFile = Schema.Struct({
  url: text,
  sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  filename: Schema.optionalKey(text),
});
const vfxDetail = Schema.Struct({
  id: Schema.Int,
  assets: Schema.Struct({
    flipbook: Schema.optionalKey(assetFile),
    model: Schema.optionalKey(assetFile),
  }),
  native3d: Schema.optionalKey(Schema.NullOr(NativeVfx)),
  roblox: Schema.optionalKey(Schema.Unknown),
});
type File = {
  url: string;
  label: "Thumbnail" | "VFX model" | "VFX flipbook";
  hash?: string;
  nativeVfx?: NativeVfx;
};

async function resolveFiles(
  kind: Kind,
  source: Source,
  get: (url: string) => Promise<Response>,
): Promise<File[]> {
  const { url } = source;
  if (kind === "thumbnail") {
    if (!url.startsWith(origin + "/library/images/") && !url.startsWith("https://tr.rbxcdn.com/"))
      throw new Error("Invalid thumbnail path");
    return [{ url, label: "Thumbnail" }];
  }
  const id = /^https:\/\/intelfy\.co\/api\/vfx\/v1\/effects\/(\d+)$/.exec(url)?.[1];
  if (!id) throw new Error("Invalid VFX source");
  const effect = Schema.decodeUnknownSync(vfxDetail)(await (await get(url)).json());
  if (effect.id !== Number(id)) throw new Error("Unexpected VFX identity");
  const { model, flipbook } = effect.assets;
  const files: File[] = [];
  if (model && !source.modelId) {
    const nativeVfx = effect.native3d ?? Schema.decodeUnknownSync(NativeVfx)(effect.roblox);
    if (
      preview(model.url) !== url + "/files/model" ||
      (model.filename && model.filename !== nativeVfx.module + ".rbxm")
    )
      throw new Error("Unexpected VFX model");
    files.push({ url: preview(model.url), label: "VFX model", hash: model.sha256, nativeVfx });
  }
  if (flipbook && !source.contributionId) {
    if (preview(flipbook.url) !== url + "/files/flipbook") throw new Error("Unexpected flipbook");
    files.push({ url: preview(flipbook.url), label: "VFX flipbook", hash: flipbook.sha256 });
  }
  return files;
}

async function download(response: Response, model: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const limit = 32 * 1024 * 1024;
  if (!response.body || Number(response.headers.get("content-length")) > limit)
    throw new Error("Invalid asset length");
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error("Oversized asset");
    parts.push(chunk);
  }
  const data = Buffer.concat(parts);
  if (
    model
      ? !isRbxmContainer(data)
      : !data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
  )
    throw new Error("Unexpected asset format");
  return data;
}

async function storeFile(
  db: Catalog,
  bucket: Bucket,
  file: File,
  name: string,
  get: (url: string) => Promise<Response>,
) {
  const model = !!file.nativeVfx;
  const kind = model ? "model" : "image";
  const mime = model ? rbxmMime : "image/png";
  const load = () => get(file.url).then((response) => download(response, model));
  const hash = async (data: Uint8Array<ArrayBuffer>) =>
    Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString("hex");
  let digest: string;
  let data: Uint8Array<ArrayBuffer> | undefined;
  if (file.hash) {
    digest = file.hash;
  } else {
    data = await load();
    digest = await hash(data);
  }
  const existing = await db
    .prepare(
      "SELECT objectKey FROM contribution WHERE sha256=? AND sourceUrl IS NOT NULL AND objectKey IS NOT NULL LIMIT 1",
    )
    .bind(digest)
    .first<string>("objectKey");
  const key =
    existing ??
    libraryKey(
      model ? "model" : file.label === "Thumbnail" ? "thumbnail" : "flipbook",
      file.nativeVfx?.module ?? name,
      digest,
    );
  if (existing) {
    const cached = await bucket.head(key);
    if (cached) return { digest, bytes: cached.size, kind, mime, key };
  }
  if (!data) {
    data = await load();
    if (digest !== (await hash(data))) throw new Error("Intelfy file checksum mismatch");
  }
  await bucket.put(key, data, {
    onlyIf: { etagDoesNotMatch: "*" },
    customMetadata: { kind, mime },
    httpMetadata: { contentType: mime },
  });
  return { digest, bytes: data.length, kind, mime, key };
}

async function ingest(
  db: Catalog,
  bucket: Bucket,
  kind: Kind,
  source: Source,
  now: number,
  get: (url: string) => Promise<Response>,
) {
  const files = await resolveFiles(kind, source, get);
  await Array.fromAsync(files, async (file) => {
    const name = source.title.replace(/\s+/g, " ").trim().slice(0, 96).trim() || file.label;
    const stored = await storeFile(db, bucket, file, name, get);
    const native = file.nativeVfx;
    const owner = native ? "intelfy:effect:" + source.url.split("/").at(-1) : "intelfy:public";
    const tags = [file.label, ...(native ? [native.module, native.preset] : []), source.tags]
      .join(" ")
      .slice(0, 240);
    const column = native ? "modelId" : "contributionId";
    await db.batch([
      db
        .prepare(
          "INSERT INTO contribution (id,owner,sha256,kind,mime,bytes,createdAt,name,tags,searchable,sourceUrl,nativeVfx,objectKey,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'approved') ON CONFLICT(owner,sha256) DO NOTHING",
        )
        .bind(
          crypto.randomUUID(),
          owner,
          stored.digest,
          stored.kind,
          stored.mime,
          stored.bytes,
          new Date(now).toISOString(),
          name,
          tags,
          (name + " " + tags).toLowerCase(),
          file.url,
          native ? JSON.stringify(native) : null,
          stored.key,
        ),
      db
        .prepare(
          "UPDATE reference SET " +
            column +
            "=(SELECT id FROM contribution WHERE owner=? AND sha256=?) WHERE kind=? AND url=?",
        )
        .bind(owner, stored.digest, kind, source.url),
    ]);
  });
  await db
    .prepare("UPDATE reference SET downloadAfter=? WHERE kind=? AND url=?")
    .bind(
      files.length || source.contributionId || source.modelId ? null : now + week,
      kind,
      source.url,
    )
    .run();
}

async function update(db: Catalog, kind: Kind, now: number, request: RequestPage, bucket: Bucket) {
  const cooldown = "backoff:" + kind;
  const until = await db
    .prepare("SELECT due FROM crawl WHERE kind=?")
    .bind(cooldown)
    .first<number>("due");
  if (until && until > now) return;
  const get = async (path: string) => {
    const response = await request(preview(path), {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": "Rofoundry-References/1.0" },
    });
    if (!response.ok) {
      const after = response.headers.get("retry-after");
      const retry =
        after && /^\d+$/.test(after) ? now + Number(after) * 1000 : Date.parse(after ?? "");
      if (retry > now || response.status === 429)
        await db
          .prepare("INSERT OR REPLACE INTO crawl(kind,position,due) VALUES (?,0,?)")
          .bind(cooldown, retry > now ? retry : now + 60000)
          .run();
      throw new Error(kind + " returned " + response.status);
    }
    return response;
  };
  await sync(db, kind, now, get);
  const { results } = await db
    .prepare(
      "SELECT url,title,tags,contributionId,modelId FROM reference WHERE kind=? AND downloadAfter<=? ORDER BY downloadAfter, contributionId IS NULL, url LIMIT ?",
    )
    .bind(kind, now, batch[kind])
    .all<Source>();
  await Array.fromAsync(results, async (source) => {
    try {
      await ingest(db, bucket, kind, source, now, get);
    } catch (error) {
      await db
        .prepare("UPDATE reference SET downloadAfter=? WHERE kind=? AND url=?")
        .bind(now + 3600000, kind, source.url)
        .run();
      throw error;
    }
  });
}

export async function refresh(
  db: Catalog,
  bucket: Bucket,
  now: number,
  request: RequestPage = fetch,
) {
  const failures: unknown[] = [];
  await Array.fromAsync(referenceKinds, async (kind) => {
    try {
      await update(db, kind, now, request, bucket);
    } catch (error) {
      failures.push(error);
    }
  });
  if (failures.length) throw new AggregateError(failures, "Reference refresh failed");
}

export default {
  scheduled(event: ScheduledController, env: { CATALOG: D1Database; CONTRIBUTIONS: R2Bucket }) {
    return refresh(env.CATALOG, env.CONTRIBUTIONS, event.scheduledTime);
  },
};
