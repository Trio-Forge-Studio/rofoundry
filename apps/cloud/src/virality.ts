import { referenceKinds } from "@rofoundry/contracts/cloud";
import { Schema } from "effect";
import { libraryKey } from "./assetKeys.ts";

const origin = "https://intelfy.co";
const pageSize = 50;
const day = 86400_000;
const week = 7 * day;
type Kind = (typeof referenceKinds)[number];
type Catalog = Pick<D1Database, "prepare" | "batch">;
type RequestPage = (url: string, init: RequestInit) => Promise<Response>;
const text = Schema.NonEmptyString.check(Schema.isMaxLength(1024));
const thumbnails = Schema.Struct({ images: Schema.Array(Schema.Unknown) });
const thumbnailEntry = Schema.Struct({
  title: Schema.optionalKey(text),
  genre: Schema.optionalKey(text),
  game: Schema.optionalKey(Schema.Struct({ name: text, genre: text })),
  url: text.check(Schema.makeFilter((url) => isPreview(url))),
});
const effects = Schema.Struct({ total: Schema.Int, results: Schema.Array(Schema.Unknown) });
const effectEntry = Schema.Struct({
  id: Schema.Int,
  name: text,
  family: text,
  usage: text,
  hue: text,
  pack: text,
});
const genres = Schema.Struct({ genres: Schema.NonEmptyArray(Schema.Struct({ genre: text })) });

function parse(value: string) {
  const url = URL.parse(value, origin);
  // The source now lists its files on this host. References keep the old one, which is part of their key.
  if (url?.origin === "https://naagstudio.com") url.host = new URL(origin).host;
  return url;
}

function isPreview(value: string) {
  const url = parse(value);
  return (
    url?.protocol === "https:" &&
    !url.username &&
    !url.password &&
    (url.origin === origin || url.origin === "https://tr.rbxcdn.com")
  );
}

function preview(value: string) {
  const url = parse(value);
  if (!url || !isPreview(value)) throw new Error("Unexpected preview host");
  return url.href;
}

async function page(kind: Kind, offset: number, get: (path: string) => Promise<Response>) {
  if (kind === "vfx") {
    const response = await get("/api/vfx/v1/search?limit=" + pageSize + "&offset=" + offset);
    const { total, results } = Schema.decodeUnknownSync(effects)(await response.json());
    const next = offset + results.length;
    return {
      items: results
        .filter(Schema.is(effectEntry))
        .map(({ id, name, pack, family, hue, usage }) => ({
          url: origin + "/api/vfx/v1/effects/" + id,
          title: name,
          tags: [pack, family, hue, usage].join(" "),
        })),
      entries: results.length,
      // An empty page ends the crawl, even when the source announces more.
      next: results.length && next < total ? next : 0,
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
    items: images.filter(Schema.is(thumbnailEntry)).map((image) => ({
      url: preview(image.url),
      title: image.title ?? image.game?.name ?? genre,
      tags: image.genre ?? image.game?.genre ?? genre,
    })),
    entries: images.length,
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
  const stuck = "stuck:" + kind;
  const { items, entries, next } = await page(kind, offset, get).catch(async (error: unknown) => {
    const since = await db
      .prepare("SELECT due FROM crawl WHERE kind=? AND position=?")
      .bind(stuck, offset)
      .first<number>("due");
    // An outage passes, so the page is asked again. After a day the crawl goes on without it.
    if (since === null)
      await db
        .prepare("INSERT OR REPLACE INTO crawl(kind,position,due) VALUES(?,?,?)")
        .bind(stuck, offset, now)
        .run();
    else if (now - since >= day)
      await checkpoint(offset + (kind === "vfx" ? pageSize : 1), now).run();
    throw error;
  });
  await db.batch([
    db.prepare("DELETE FROM crawl WHERE kind=?").bind(stuck),
    db
      .prepare(`INSERT INTO reference(kind,url,title,tags,observed)
      SELECT ?,json_extract(value,'$.url'),json_extract(value,'$.title'),json_extract(value,'$.tags'),?
      FROM json_each(?) WHERE true ON CONFLICT(kind,url) DO UPDATE SET
        title=excluded.title,tags=excluded.tags,observed=excluded.observed`)
      .bind(kind, now, JSON.stringify(items)),
    checkpoint(next, next ? now : now + week),
  ]);
  // The crawl has moved on, but a page without one valid entry means that the source changed.
  if (entries && !items.length) throw new Error("No valid entry on the " + kind + " page");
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
};
const batch = { thumbnail: 2, vfx: 3 };
const assetFile = Schema.Struct({
  url: text,
  sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
});
const vfxDetail = Schema.Struct({
  id: Schema.Int,
  assets: Schema.Struct({
    flipbook: Schema.optionalKey(assetFile),
  }),
});
type ImageFile = {
  url: string;
  label: "Thumbnail" | "VFX flipbook";
  hash?: string;
};

async function resolveImage(
  kind: Kind,
  source: Source,
  get: (url: string) => Promise<Response>,
): Promise<ImageFile | undefined> {
  const { url } = source;
  if (kind === "thumbnail") {
    if (!url.startsWith(origin + "/library/images/") && !url.startsWith("https://tr.rbxcdn.com/"))
      throw new Error("Invalid thumbnail path");
    return { url, label: "Thumbnail" };
  }
  const id = /^https:\/\/intelfy\.co\/api\/vfx\/v1\/effects\/(\d+)$/.exec(url)?.[1];
  if (!id) throw new Error("Invalid VFX source");
  const effect = Schema.decodeUnknownSync(vfxDetail)(await (await get(url)).json());
  if (effect.id !== Number(id)) throw new Error("Unexpected VFX identity");
  const { flipbook } = effect.assets;
  if (!flipbook) return undefined;
  if (preview(flipbook.url) !== url + "/files/flipbook") throw new Error("Unexpected flipbook");
  return { url: preview(flipbook.url), label: "VFX flipbook", hash: flipbook.sha256 };
}

async function download(response: Response): Promise<Uint8Array<ArrayBuffer>> {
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
  if (!data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    throw new Error("Unexpected asset format");
  return data;
}

async function storeFile(
  db: Catalog,
  bucket: Bucket,
  file: ImageFile,
  name: string,
  get: (url: string) => Promise<Response>,
) {
  const load = () => get(file.url).then(download);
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
      "SELECT objectKey FROM contribution WHERE sha256=? AND kind='image' AND mime='image/png' AND sourceUrl IS NOT NULL AND objectKey IS NOT NULL LIMIT 1",
    )
    .bind(digest)
    .first<string>("objectKey");
  const key =
    existing ?? libraryKey(file.label === "Thumbnail" ? "thumbnail" : "flipbook", name, digest);
  if (existing) {
    const cached = await bucket.head(key);
    if (cached) return { digest, bytes: cached.size, key };
  }
  if (!data) {
    data = await load();
    if (digest !== (await hash(data))) throw new Error("Intelfy file checksum mismatch");
  }
  await bucket.put(key, data, {
    onlyIf: { etagDoesNotMatch: "*" },
    customMetadata: { kind: "image", mime: "image/png" },
    httpMetadata: { contentType: "image/png" },
  });
  return { digest, bytes: data.length, key };
}

async function ingest(
  db: Catalog,
  bucket: Bucket,
  kind: Kind,
  source: Source,
  now: number,
  get: (url: string) => Promise<Response>,
) {
  const file = await resolveImage(kind, source, get);
  if (!file) {
    await db
      .prepare("UPDATE reference SET downloadAfter=? WHERE kind=? AND url=?")
      .bind(now + week, kind, source.url)
      .run();
    return;
  }
  const name = source.title.replace(/\s+/g, " ").trim().slice(0, 96).trim() || file.label;
  const stored = await storeFile(db, bucket, file, name, get);
  const tags = [file.label, source.tags].join(" ").slice(0, 240);
  await db.batch([
    db
      .prepare(`INSERT INTO contribution (id,owner,sha256,kind,mime,bytes,createdAt,name,tags,searchable,sourceUrl,objectKey,status)
      VALUES (?,'intelfy:public',?,'image','image/png',?,?,?,?,?,?,?,'approved') ON CONFLICT(owner,sha256) DO NOTHING`)
      .bind(
        crypto.randomUUID(),
        stored.digest,
        stored.bytes,
        new Date(now).toISOString(),
        name,
        tags,
        (name + " " + tags).toLowerCase(),
        file.url,
        stored.key,
      ),
    db
      .prepare(`UPDATE reference SET downloadAfter=NULL,
      contributionId=(SELECT id FROM contribution WHERE owner='intelfy:public' AND sha256=?)
      WHERE kind=? AND url=?`)
      .bind(stored.digest, kind, source.url),
  ]);
}

async function update(db: Catalog, kind: Kind, now: number, request: RequestPage, bucket: Bucket) {
  const cooldown = "backoff:" + kind;
  const coolingDown = async () => {
    const until = await db
      .prepare("SELECT due FROM crawl WHERE kind=?")
      .bind(cooldown)
      .first<number>("due");
    return !!until && until > now;
  };
  if (await coolingDown()) return;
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
  // A page that cannot be read must not hold back the files that earlier pages listed.
  const [listed] = await Promise.allSettled([sync(db, kind, now, get)]);
  if (listed.status === "rejected" && (await coolingDown())) throw listed.reason;
  const { results } = await db
    .prepare(
      "SELECT url,title,tags FROM reference WHERE kind=? AND contributionId IS NULL AND downloadAfter<=? ORDER BY downloadAfter, url LIMIT ?",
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
  if (listed.status === "rejected") throw listed.reason;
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
