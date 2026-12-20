import { hubProduct } from "@rofoundry/contracts/cloud";
import { isAdmin } from "./roles.ts";
import {
  type GetSession,
  type InviteEnv,
  message,
  revokeInvite,
  sendInvite,
  stateOf,
} from "./invites.ts";

// The site's admin dashboard reads and acts through these routes. Each answers only an account
// whose role includes admin, and each POST only a request from the site. Bans, sign-outs,
// impersonation and roles go through Better Auth's admin plugin at /api/auth/admin/* instead.
export const adminPath = "/v1/admin";

const day = 24 * 60 * 60 * 1000;
export const pageSize = 25;
const iso = (ms: number) => new Date(ms).toISOString();
const isoOrNull = (ms: number | null) => (ms === null ? null : iso(ms));

async function all<T>(env: InviteEnv, sql: string, ...params: unknown[]) {
  return (
    await env.DB.prepare(sql)
      .bind(...params)
      .all<T>()
  ).results;
}

async function first<T>(env: InviteEnv, sql: string, ...params: unknown[]) {
  return (await all<T>(env, sql, ...params))[0];
}

const page = (url: URL) => Math.max(1, Math.floor(Number(url.searchParams.get("page"))) || 1);

// The account's active hub license: purchased when a Checkout paid for it, granted otherwise.
const licenseOf = (alias: string) => `(
  SELECT CASE WHEN e.checkoutSessionId IS NULL THEN 'granted' ELSE 'purchased' END
  FROM entitlement e
  WHERE e.userId = ${alias}.id AND e.product = '${hubProduct}' AND e.status = 'active'
  ORDER BY e.createdAt LIMIT 1
)`;

// The plugin lifts an expired ban at the next sign-in, so a past `banExpires` no longer bans.
const bannedOf = (alias: string) =>
  `(coalesce(${alias}.banned, 0) = 1 AND (${alias}.banExpires IS NULL OR ${alias}.banExpires > ${Date.now()}))`;

type License = "purchased" | "granted" | null;
interface UserRow {
  id: string;
  name: string;
  email: string;
  createdAt: number;
  license: License;
}

const userSummary = (row: UserRow) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  joinedAt: iso(row.createdAt),
  license: row.license,
});

interface SaleRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  status: "active" | "revoked";
  amount: number | null;
  currency: string | null;
  receiptUrl: string | null;
  createdAt: number;
}

const saleSelect = `SELECT e.id, e.userId, u.name, u.email, e.status, e.amount, e.currency,
  e.receiptUrl, e.createdAt
FROM entitlement e JOIN user u ON u.id = e.userId
WHERE e.checkoutSessionId IS NOT NULL AND e.status IN ('active', 'revoked')
ORDER BY e.createdAt DESC`;

const sale = (row: SaleRow) => ({
  id: row.id,
  userId: row.userId,
  name: row.name,
  email: row.email,
  status: row.status,
  amount: row.amount,
  currency: row.currency,
  receiptUrl: row.receiptUrl,
  at: iso(row.createdAt),
});

async function overview(env: InviteEnv) {
  const now = Date.now();
  // Thirty UTC days, today included.
  const start = Math.floor(now / day) * day - 29 * day;
  const [accounts, licenses, revenue, invites, machines, signups, recentUsers, recentSales] =
    await Promise.all([
      first<{ total: number; verified: number; week: number; month: number }>(
        env,
        `SELECT count(*) AS total, coalesce(sum(emailVerified), 0) AS verified,
  coalesce(sum(createdAt >= ?), 0) AS week, coalesce(sum(createdAt >= ?), 0) AS month FROM user`,
        now - 7 * day,
        now - 30 * day,
      ),
      first<{ purchased: number; granted: number }>(
        env,
        `SELECT coalesce(sum(license = 'purchased'), 0) AS purchased,
  coalesce(sum(license = 'granted'), 0) AS granted
FROM (SELECT ${licenseOf("u")} AS license FROM user u)`,
      ),
      all<{ currency: string; amount: number; count: number }>(
        env,
        `SELECT currency, sum(amount) AS amount, count(*) AS count FROM entitlement
WHERE status = 'active' AND checkoutSessionId IS NOT NULL AND amount IS NOT NULL
  AND currency IS NOT NULL
GROUP BY currency ORDER BY amount DESC`,
      ),
      first<{ pending: number; accepted: number }>(
        env,
        `SELECT coalesce(sum(status = 'pending' AND expiresAt > ?), 0) AS pending,
  coalesce(sum(status = 'accepted'), 0) AS accepted FROM licenseInvite`,
        now,
      ),
      first<{ total: number; active: number }>(
        env,
        `SELECT count(*) AS total, coalesce(sum(lastSeenAt >= ?), 0) AS active FROM environment`,
        now - 7 * day,
      ),
      all<{ day: string; count: number }>(
        env,
        `SELECT strftime('%Y-%m-%d', createdAt / 1000, 'unixepoch') AS day, count(*) AS count
FROM user WHERE createdAt >= ? GROUP BY day`,
        start,
      ),
      all<UserRow>(
        env,
        `SELECT u.id, u.name, u.email, u.createdAt, ${licenseOf("u")} AS license
FROM user u ORDER BY u.createdAt DESC LIMIT 5`,
      ),
      all<SaleRow>(env, saleSelect + " LIMIT 5"),
    ]);
  const counts = new Map(signups.map((row) => [row.day, row.count]));
  return {
    accounts: accounts ?? { total: 0, verified: 0, week: 0, month: 0 },
    licenses: licenses ?? { purchased: 0, granted: 0 },
    revenue,
    invites: invites ?? { pending: 0, accepted: 0 },
    machines: machines ?? { total: 0, active: 0 },
    signups: Array.from({ length: 30 }, (_, index) => {
      const date = iso(start + index * day).slice(0, 10);
      return { day: date, count: counts.get(date) ?? 0 };
    }),
    recentUsers: recentUsers.map(userSummary),
    recentSales: recentSales.map(sale),
  };
}

const licenseFilters = new Set(["all", "licensed", "purchased", "granted", "none"]);

// The CRM list: accounts newest first, by email or name and by license.
async function userList(env: InviteEnv, url: URL) {
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const filter = url.searchParams.get("license") ?? "all";
  const current = page(url);
  const rows = await all<
    UserRow & {
      verified: number;
      machines: number;
      lastSeenAt: number | null;
      role: string | null;
      banned: number;
      total: number;
    }
  >(
    env,
    `WITH accounts AS (
  SELECT u.id, u.name, u.email, u.emailVerified AS verified, u.createdAt,
    ${licenseOf("u")} AS license,
    (SELECT count(*) FROM environment v WHERE v.userId = u.id) AS machines,
    (SELECT max(t) FROM (
      SELECT updatedAt AS t FROM session WHERE userId = u.id
      UNION ALL SELECT lastSeenAt FROM environment WHERE userId = u.id
    )) AS lastSeenAt,
    u.role, ${bannedOf("u")} AS banned
  FROM user u
  WHERE ?1 = '' OR instr(u.email, ?1) > 0 OR instr(lower(u.name), ?1) > 0
)
SELECT *, count(*) OVER () AS total FROM accounts
WHERE ?2 = 'all' OR (?2 = 'licensed' AND license IS NOT NULL)
  OR (?2 = 'none' AND license IS NULL) OR license = ?2
ORDER BY createdAt DESC LIMIT ?3 OFFSET ?4`,
    query,
    licenseFilters.has(filter) ? filter : "all",
    pageSize,
    (current - 1) * pageSize,
  );
  return {
    users: rows.map((row) => ({
      ...userSummary(row),
      verified: row.verified === 1,
      machines: row.machines,
      lastSeenAt: isoOrNull(row.lastSeenAt),
      admin: isAdmin(row.role),
      banned: row.banned === 1,
    })),
    total: rows[0]?.total ?? 0,
    page: current,
    pageSize,
  };
}

async function userDetail(env: InviteEnv, id: string) {
  const account = await first<
    UserRow & {
      verified: number;
      role: string | null;
      banned: number;
      banReason: string | null;
      banExpires: number | null;
    }
  >(
    env,
    `SELECT u.id, u.name, u.email, u.emailVerified AS verified, u.createdAt,
  ${licenseOf("u")} AS license, u.role, ${bannedOf("u")} AS banned, u.banReason, u.banExpires
FROM user u WHERE u.id = ?`,
    id,
  );
  if (!account) return message("This account does not exist.", 404);
  const now = Date.now();
  const [licenses, sessions, invites, notes] = await Promise.all([
    all<{
      id: string;
      product: string;
      status: "pending" | "active" | "revoked";
      checkoutSessionId: string | null;
      amount: number | null;
      currency: string | null;
      receiptUrl: string | null;
      createdAt: number;
    }>(
      env,
      `SELECT id, product, status, checkoutSessionId, amount, currency, receiptUrl, createdAt
FROM entitlement WHERE userId = ? AND status != 'pending' ORDER BY createdAt DESC`,
      id,
    ),
    all<{
      id: string;
      userAgent: string | null;
      createdAt: number;
      updatedAt: number;
      lastSeenAt: number | null;
      impersonatedBy: string | null;
    }>(
      env,
      `SELECT s.id, s.userAgent, s.createdAt, s.updatedAt, v.lastSeenAt, s.impersonatedBy
FROM session s LEFT JOIN environment v ON v.sessionId = s.id
WHERE s.userId = ? AND s.expiresAt > ? ORDER BY max(s.updatedAt, coalesce(v.lastSeenAt, 0)) DESC`,
      id,
      now,
    ),
    all<{
      id: string;
      kind: "invite" | "grant";
      status: "pending" | "accepted" | "revoked";
      createdAt: number;
      expiresAt: number;
      acceptedAt: number | null;
    }>(
      env,
      `SELECT id, kind, status, createdAt, expiresAt, acceptedAt FROM licenseInvite
WHERE email = ? OR userId = ? ORDER BY createdAt DESC`,
      account.email,
      id,
    ),
    all<{ id: string; text: string; createdAt: number; author: string | null }>(
      env,
      `SELECT n.id, n.text, n.createdAt, a.name AS author FROM adminNote n
LEFT JOIN user a ON a.id = n.authorId WHERE n.userId = ? ORDER BY n.createdAt DESC`,
      id,
    ),
  ]);
  return Response.json({
    user: {
      ...userSummary(account),
      verified: account.verified === 1,
      admin: isAdmin(account.role),
      banned: account.banned === 1,
      banReason: account.banned === 1 ? account.banReason : null,
      banExpires: account.banned === 1 ? isoOrNull(account.banExpires) : null,
    },
    licenses: licenses.map((row) => ({
      id: row.id,
      product: row.product,
      status: row.status,
      source: row.checkoutSessionId ? "purchased" : "granted",
      amount: row.amount,
      currency: row.currency,
      receiptUrl: row.receiptUrl,
      at: iso(row.createdAt),
    })),
    sessions: sessions.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      signedInAt: iso(row.createdAt),
      lastActiveAt: iso(Math.max(row.updatedAt, row.lastSeenAt ?? 0)),
      machine: row.lastSeenAt !== null,
      // An admin signed in as the account through the plugin.
      impersonated: row.impersonatedBy !== null,
    })),
    invites: invites.map((row) => ({
      id: row.id,
      kind: row.kind,
      state: stateOf({ status: row.status, expiresAt: new Date(row.expiresAt) }, now),
      sentAt: iso(row.createdAt),
      acceptedAt: isoOrNull(row.acceptedAt),
    })),
    notes: notes.map((row) => ({
      id: row.id,
      text: row.text,
      author: row.author,
      at: iso(row.createdAt),
    })),
  });
}

const inviteStates = new Set<string>(["pending", "accepted", "revoked", "expired"]);

async function inviteList(env: InviteEnv, url: URL) {
  const now = Date.now();
  const rows = await all<{
    id: string;
    email: string;
    kind: "invite" | "grant";
    status: "pending" | "accepted" | "revoked";
    createdAt: number;
    expiresAt: number;
    acceptedAt: number | null;
    userId: string | null;
  }>(
    env,
    `SELECT i.id, i.email, i.kind, i.status, i.createdAt, i.expiresAt, i.acceptedAt,
  coalesce(i.userId, (SELECT u.id FROM user u WHERE u.email = i.email)) AS userId
FROM licenseInvite i ORDER BY i.createdAt DESC LIMIT 200`,
  );
  const state = url.searchParams.get("state") ?? "";
  const list = rows.map((row) => ({
    id: row.id,
    email: row.email,
    kind: row.kind,
    state: stateOf({ status: row.status, expiresAt: new Date(row.expiresAt) }, now),
    sentAt: iso(row.createdAt),
    expiresAt: iso(row.expiresAt),
    acceptedAt: isoOrNull(row.acceptedAt),
    userId: row.userId,
  }));
  return {
    invites: inviteStates.has(state) ? list.filter((invite) => invite.state === state) : list,
  };
}

async function saleList(env: InviteEnv, url: URL) {
  const current = page(url);
  const [rows, count] = await Promise.all([
    all<SaleRow>(env, saleSelect + " LIMIT ? OFFSET ?", pageSize, (current - 1) * pageSize),
    first<{ total: number }>(
      env,
      `SELECT count(*) AS total FROM entitlement
WHERE checkoutSessionId IS NOT NULL AND status IN ('active', 'revoked')`,
    ),
  ]);
  return { sales: rows.map(sale), total: count?.total ?? 0, page: current, pageSize };
}

async function addNote(env: InviteEnv, authorId: string, userId: string, body: unknown) {
  const raw = typeof body === "object" && body && "text" in body ? body.text : undefined;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > 2000) return message("Write a note of 1 to 2000 characters.", 400);
  const exists = await first<{ id: string }>(env, "SELECT id FROM user WHERE id = ?", userId);
  if (!exists) return message("This account does not exist.", 404);
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO adminNote (id, userId, authorId, text, createdAt) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, userId, authorId, text, Date.now())
    .run();
  return Response.json({ id }, { status: 201 });
}

async function deleteNote(env: InviteEnv, id: string) {
  const { meta } = await env.DB.prepare("DELETE FROM adminNote WHERE id = ?").bind(id).run();
  return new Response(null, { status: meta.changes ? 204 : 404 });
}

// Only a license with no Checkout. A purchase ends through a refund in Stripe, whose webhook
// revokes it.
async function revokeLicense(env: InviteEnv, id: string) {
  const { meta } = await env.DB.prepare(
    `UPDATE entitlement SET status = 'revoked', updatedAt = ?
WHERE id = ? AND status = 'active' AND checkoutSessionId IS NULL`,
  )
    .bind(Date.now(), id)
    .run();
  return meta.changes
    ? new Response(null, { status: 204 })
    : message("Only an active granted license can be revoked.", 409);
}

const id = String.raw`([\w-]+)`;
const routes: [RegExp, "GET" | "POST", (match: string[], context: Context) => Promise<Response>][] =
  [
    [/^\/overview$/, "GET", async (_, { env }) => Response.json(await overview(env))],
    [/^\/users$/, "GET", async (_, { env, url }) => Response.json(await userList(env, url))],
    [new RegExp(`^/users/${id}$`), "GET", async ([, user = ""], { env }) => userDetail(env, user)],
    [
      new RegExp(`^/users/${id}/notes$`),
      "POST",
      async ([, user = ""], { env, admin, request }) =>
        addNote(env, admin, user, await request.json().catch(() => null)),
    ],
    [
      new RegExp(`^/notes/${id}/delete$`),
      "POST",
      async ([, note = ""], { env }) => deleteNote(env, note),
    ],
    [
      new RegExp(`^/licenses/${id}/revoke$`),
      "POST",
      async ([, license = ""], { env }) => revokeLicense(env, license),
    ],
    [/^\/invites$/, "GET", async (_, { env, url }) => Response.json(await inviteList(env, url))],
    [
      /^\/invites$/,
      "POST",
      async (_, { env, admin, request }) => {
        const body: unknown = await request.json().catch(() => null);
        const email = typeof body === "object" && body && "email" in body ? body.email : undefined;
        return sendInvite(env, admin, email);
      },
    ],
    [
      new RegExp(`^/invites/${id}/revoke$`),
      "POST",
      async ([, invite = ""], { env }) => revokeInvite(env, invite),
    ],
    [/^\/sales$/, "GET", async (_, { env, url }) => Response.json(await saleList(env, url))],
  ];

interface Context {
  env: InviteEnv;
  request: Request;
  url: URL;
  admin: string;
}

export async function adminApi(request: Request, env: InviteEnv, getSession: GetSession) {
  const session = await getSession(request.headers);
  if (!session) return message("Sign in to continue.", 401);
  if (!isAdmin(session.user.role)) return message("Only an admin can do this.", 403);
  const url = new URL(request.url);
  const route = url.pathname.slice(adminPath.length);
  for (const [pattern, method, handle] of routes) {
    const match = pattern.exec(route);
    if (!match) continue;
    if (request.method !== method) continue;
    // Only the site acts, so another origin cannot act for the admin.
    if (method === "POST" && request.headers.get("Origin") !== env.SITE_URL)
      return new Response(null, { status: 403 });
    return handle([...match], { env, request, url, admin: session.user.id });
  }
  return new Response(null, { status: 404 });
}
