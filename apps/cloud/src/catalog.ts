import { contributionPath, referencePath, ReferenceQuery } from "@rofoundry/contracts/cloud";
import { communityPath } from "@rofoundry/contracts/community";
import { Schema } from "effect";
import { purchaseStatus, type BillingEnv } from "./billing.ts";
import { communityApi } from "./community.ts";
import { uploadKey } from "./assetKeys.ts";

export interface CatalogEnv extends BillingEnv {
  CATALOG: D1Database;
  CONTRIBUTIONS: R2Bucket;
  ASSET_RATE_LIMIT: RateLimit;
  PREVIEW_RATE_LIMIT: RateLimit;
}

async function contribute(request: Request, env: CatalogEnv, userId: string) {
  const kind = request.headers.get("x-asset-kind");
  const digest = request.headers.get("x-asset-sha256");
  const mime = request.headers.get("content-type");
  const size = Number(request.headers.get("content-length"));
  const valid =
    ((kind === "image" || kind === "icon") && mime === "image/png") ||
    (kind === "model" && (mime === "model/gltf-binary" || mime === "model/fbx")) ||
    (kind === "animation" && mime === "model/gltf-binary") ||
    (kind === "sound" && (mime === "audio/wav" || mime === "audio/mpeg"));
  if (!valid || !digest || !/^[a-f0-9]{64}$/.test(digest) || !request.body)
    return new Response(null, { status: 400 });
  if (!Number.isSafeInteger(size) || size <= 0 || size > 32 * 1024 * 1024)
    return new Response(null, { status: 413 });
  const data = await request.arrayBuffer();
  if (
    data.byteLength !== size ||
    Buffer.from(await crypto.subtle.digest("SHA-256", data)).toString("hex") !== digest
  )
    return new Response(null, { status: 400 });
  const key = uploadKey(kind, mime, digest);
  await env.CONTRIBUTIONS.put(key, data, {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: mime },
    customMetadata: { kind, mime },
  });
  const name = `${kind[0]!.toUpperCase()}${kind.slice(1)} ${digest.slice(0, 8)}`;
  await env.CATALOG.prepare(
    `INSERT INTO contribution (id, owner, sha256, kind, mime, bytes, createdAt, name, searchable, objectKey)
     VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner, sha256) DO NOTHING`,
  )
    .bind(
      crypto.randomUUID(),
      userId,
      digest,
      kind,
      mime,
      size,
      new Date().toISOString(),
      name,
      name.toLowerCase(),
      key,
    )
    .run();
  return new Response(null, { status: 202 });
}

export async function catalogApi(
  request: Request,
  env: CatalogEnv,
  userId: string,
  canReview: boolean,
) {
  const url = new URL(request.url);
  const community = url.pathname.startsWith(communityPath + "/");
  const file = community && request.method === "GET";
  const preview = file && !url.searchParams.has("intent");
  const limiter = preview ? env.PREVIEW_RATE_LIMIT : env.ASSET_RATE_LIMIT;
  const route = file ? communityPath : url.pathname;
  const { success } = await limiter.limit({ key: route + " " + userId });
  if (!success) return new Response(null, { status: 429 });
  if (!(await purchaseStatus(env, userId)).owned) return new Response(null, { status: 403 });
  if (community) return communityApi(request, url, env, userId, canReview);
  if (url.pathname === contributionPath && request.method === "POST")
    return contribute(request, env, userId);
  if (url.pathname !== referencePath || request.method !== "GET")
    return new Response(null, { status: 405 });
  const kind = url.searchParams.get("kind") ?? "";
  const query = url.searchParams.get("q")?.trim() ?? "";
  if (!Schema.is(ReferenceQuery)({ kind, query })) return new Response(null, { status: 400 });
  const { results } = await env.CATALOG.prepare(
    `SELECT kind,url,title,tags,observed FROM reference WHERE kind=?
    AND instr(lower(title || ' ' || tags),lower(?))>0 ORDER BY observed DESC,url LIMIT 24`,
  )
    .bind(kind, query)
    .all();
  return Response.json({ source: "Intelfy", results });
}
