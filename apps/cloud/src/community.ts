import {
  CommunityAction,
  CommunityItem,
  type CommunityPage,
  CommunityQuery,
  communityPageSize,
  communityPath,
  rbxmMime,
} from "@rofoundry/contracts/community";
import { Schema } from "effect";
import type { CatalogEnv } from "./catalog.ts";

const available = `c.mime <> '${rbxmMime}' AND c.nativeVfx IS NULL
  AND c.kind <> 'rig' AND (c.kind <> 'animation' OR c.mime = 'model/gltf-binary')`;

const reported = `EXISTS (SELECT 1 FROM community_activity
  WHERE contributionId=c.id AND reported=1)`;
const reviewable = `(c.status='pending' OR (c.status='approved' AND ${reported}))`;

const selectItem = `SELECT c.id, c.kind, c.mime, c.sha256, c.bytes, c.name, c.tags, c.createdAt, c.status,
  c.sourceUrl, c.owner=?1 AS mine, a.favorite,
  CASE WHEN ?2 THEN ${reported} ELSE a.reported END AS reported,
  (SELECT count(*) FROM community_activity WHERE contributionId=c.id AND used=1) AS uses`;
const fromItem = `FROM contribution c
  LEFT JOIN community_activity a ON a.contributionId=c.id AND a.account=?1`;

type Row = Omit<CommunityItem, "mine" | "favorite" | "reported" | "sourceUrl"> & {
  sourceUrl: string | null;
  mine: number;
  favorite: number | null;
  reported: number | null;
};

function item({ sourceUrl, ...row }: Row, review = false): CommunityItem {
  return {
    ...row,
    ...(review && sourceUrl && { sourceUrl }),
    mine: !!row.mine,
    favorite: !!row.favorite,
    reported: !!row.reported,
  };
}

async function browse(db: D1Database, user: string, canReview: boolean, query: CommunityQuery) {
  if (query.collection === "review" && !canReview) return new Response(null, { status: 403 });
  const where = {
    community: "c.status='approved'",
    favorites: "c.status='approved' AND a.favorite=1",
    mine: "c.owner=?1",
    review: reviewable,
  }[query.collection];
  const popular = query.sort === "popular" ? "uses DESC," : "";
  const { results } = await db
    .prepare(
      `${selectItem} ${fromItem}
     WHERE ${available} AND ${where} AND (?3='all' OR c.kind=?3) AND instr(c.searchable,?4)>0
       AND (?7 OR c.kind <> 'vfx')
       AND (?8 OR c.kind <> 'animation')
     ORDER BY ${popular} c.createdAt DESC, c.id LIMIT ?5 OFFSET ?6`,
    )
    .bind(
      user,
      Number(canReview),
      query.kind,
      query.query.trim().toLowerCase(),
      communityPageSize + 1,
      query.offset,
      Number(query.includeVfx || query.kind === "vfx"),
      Number(query.includeMotion || query.kind === "animation"),
    )
    .all<Row>();
  return Response.json({
    items: results
      .slice(0, communityPageSize)
      .map((row) => item(row, query.collection === "review")),
    nextOffset: results.length > communityPageSize ? query.offset + communityPageSize : null,
    canReview,
  } satisfies CommunityPage);
}

function activity(
  db: D1Database,
  user: string,
  id: string,
  field: "favorite" | "reported" | "used",
  value: boolean,
) {
  return db
    .prepare(
      `INSERT INTO community_activity (contributionId,account,${field})
     SELECT id,?,? FROM contribution c WHERE id=? AND status='approved' AND ${available}
     ON CONFLICT(contributionId,account) DO UPDATE SET ${field}=excluded.${field}`,
    )
    .bind(user, Number(value), id)
    .run();
}

async function act(db: D1Database, user: string, canReview: boolean, input: CommunityAction) {
  const { id } = input;
  switch (input.action) {
    case "withdraw":
      return db
        .prepare(
          `UPDATE contribution AS c SET status='withdrawn'
          WHERE ${available} AND c.id=? AND c.owner=? AND c.status IN ('pending','approved')`,
        )
        .bind(id, user)
        .run();
    case "favorite":
      return activity(db, user, id, "favorite", input.value);
    case "report":
      return activity(db, user, id, "reported", true);
    case "approve":
    case "reject": {
      if (!canReview) return null;
      const approve = input.action === "approve";
      const decision = approve
        ? "status='approved', name=?, tags=?, searchable=?"
        : "status='rejected'";
      const fields = approve
        ? [input.name, input.tags, (input.name + " " + input.tags).toLowerCase()]
        : [];
      const [result] = await db.batch([
        db
          .prepare(`UPDATE contribution AS c SET ${decision}, reviewer=?, reviewedAt=?
          WHERE ${available} AND c.id=? AND c.owner<>? AND ${reviewable}`)
          .bind(...fields, user, new Date().toISOString(), id, user),
        db
          .prepare(`UPDATE community_activity SET reported=0 WHERE contributionId=?
          AND reported=1 AND EXISTS (SELECT 1 FROM contribution
            WHERE id=? AND reviewer=? AND status IN ('approved','rejected'))`)
          .bind(id, id, user),
      ]);
      return result;
    }
    default:
      return null;
  }
}

async function file(
  env: CatalogEnv,
  user: string,
  canReview: boolean,
  id: string,
  importing: boolean,
) {
  const row = await env.CATALOG.prepare(
    `${selectItem}, c.owner, c.objectKey, c.vfxDocument AS document, a.used ${fromItem} WHERE c.id=?3 AND ${available}
     AND (c.status='approved' OR (?4 AND (c.owner=?1 OR (?2 AND c.status='pending'))))`,
  )
    .bind(user, Number(canReview), id, Number(!importing))
    .first<
      Row & {
        owner: string;
        objectKey: string | null;
        document: string | null;
        used: number | null;
      }
    >();
  if (!row) return new Response(null, { status: 404 });
  const { owner, objectKey, document, used, ...metadata } = row;
  const data =
    document !== null
      ? { body: document, size: new TextEncoder().encode(document).byteLength }
      : await env.CONTRIBUTIONS.get(
          objectKey ?? `pending/${encodeURIComponent(owner)}/${metadata.sha256}`,
        );
  if (!data || data.size !== metadata.bytes) return new Response(null, { status: 404 });
  if (importing) {
    const result = await activity(env.CATALOG, user, id, "used", true);
    if (!result.meta.changes) return new Response(null, { status: 404 });
    if (!used) metadata.uses++;
  }
  return new Response(data.body, {
    headers: {
      "content-type": metadata.mime,
      "content-length": String(data.size),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-community-item": encodeURIComponent(JSON.stringify(item(metadata))),
    },
  });
}

export async function communityApi(
  request: Request,
  url: URL,
  env: CatalogEnv,
  user: string,
  canReview: boolean,
) {
  const route = url.pathname.slice(communityPath.length + 1);
  if (route === "browse" || route === "action") {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    if (Number(request.headers.get("content-length") ?? Infinity) > 8192)
      return new Response(null, { status: 413 });
    const input = await request.json().catch(() => null);
    if (route === "browse" && Schema.is(CommunityQuery)(input))
      return browse(env.CATALOG, user, canReview, input);
    if (route === "action" && Schema.is(CommunityAction)(input)) {
      const result = await act(env.CATALOG, user, canReview, input);
      return new Response(null, { status: result?.meta.changes ? 204 : 403 });
    }
    return new Response(null, { status: 400 });
  }
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const intent = url.searchParams.get("intent");
  if (!Schema.is(CommunityItem.fields.id)(route) || (intent !== null && intent !== "import"))
    return new Response(null, { status: 400 });
  return file(env, user, canReview, route, intent === "import");
}
