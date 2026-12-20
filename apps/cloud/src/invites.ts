import { hubProduct } from "@rofoundry/contracts/cloud";
import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { delivery, sendEmail, type EmailEnv } from "./email.ts";
import { admin, entitlement, licenseInvite, user } from "./schema.ts";
import { grantLicense, inviteToLicense } from "./templates.ts";

export interface InviteEnv extends EmailEnv {
  DB: D1Database;
  SITE_URL: string;
}

// The site forwards both. The admin routes answer only an account in the `admin` table.
export const adminPath = "/v1/admin";
export const invitePath = "/v1/invite";

export const inviteLifetime = 14 * 24 * 60 * 60 * 1000;

type Session = { user: { id: string; email: string } } | null;
export type GetSession = (headers: Headers) => Promise<Session>;

const message = (text: string, status: number) => Response.json({ message: text }, { status });
const normalize = (email: string) => email.trim().toLowerCase();
const emailShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function digest(token: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

type InviteState = "pending" | "accepted" | "revoked" | "expired";
const stateOf = (
  row: { status: "pending" | "accepted" | "revoked"; expiresAt: Date },
  now: number,
): InviteState =>
  row.status === "pending" && row.expiresAt.getTime() <= now ? "expired" : row.status;

async function findInvite(env: InviteEnv, token: string) {
  if (!token) return undefined;
  const [row] = await drizzle(env.DB)
    .select()
    .from(licenseInvite)
    .where(eq(licenseInvite.tokenHash, await digest(token)))
    .limit(1);
  return row;
}

async function ownsLicense(env: InviteEnv, userId: string) {
  const [row] = await drizzle(env.DB)
    .select({ id: entitlement.id })
    .from(entitlement)
    .where(
      and(
        eq(entitlement.userId, userId),
        eq(entitlement.product, hubProduct),
        eq(entitlement.status, "active"),
      ),
    )
    .limit(1);
  return !!row;
}

// The invitations, newest first, and the accounts with their license, newest first.
async function overview(env: InviteEnv, query: string) {
  const db = drizzle(env.DB);
  const now = Date.now();
  const invites = await db
    .select()
    .from(licenseInvite)
    .orderBy(desc(licenseInvite.createdAt))
    .limit(100);
  const search = query.trim().toLowerCase();
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      entitlement: entitlement.id,
      checkout: entitlement.checkoutSessionId,
    })
    .from(user)
    .leftJoin(
      entitlement,
      and(
        eq(entitlement.userId, user.id),
        eq(entitlement.product, hubProduct),
        eq(entitlement.status, "active"),
      ),
    )
    .where(
      search
        ? or(
            sql`instr(${user.email}, ${search}) > 0`,
            sql`instr(lower(${user.name}), ${search}) > 0`,
          )
        : undefined,
    )
    .orderBy(desc(user.createdAt))
    .limit(50);
  return {
    invites: invites.map((row) => ({
      id: row.id,
      email: row.email,
      kind: row.kind,
      state: stateOf(row, now),
      sentAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
    })),
    users: rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      joinedAt: row.createdAt.toISOString(),
      license: !row.entitlement ? null : row.checkout ? "purchased" : "granted",
    })),
  };
}

// Emails a link to the license. An address with an account gets the grant email, and any other
// address the invitation to create one. A new invitation replaces the pending one for the address.
async function sendInvite(env: InviteEnv, invitedBy: string, address: unknown) {
  const email = typeof address === "string" ? normalize(address) : "";
  if (!emailShape.test(email)) return message("Enter a valid email address.", 400);
  const db = drizzle(env.DB);
  const [account] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  if (account && (await ownsLicense(env, account.id)))
    return message("This account already owns Rofoundry.", 409);

  const token = newToken();
  const id = crypto.randomUUID();
  const kind = account ? "grant" : "invite";
  const now = new Date();
  await db.insert(licenseInvite).values({
    id,
    email,
    tokenHash: await digest(token),
    kind,
    status: "pending",
    invitedBy,
    expiresAt: new Date(now.getTime() + inviteLifetime),
    createdAt: now,
    updatedAt: now,
  });
  const link = `${env.SITE_URL}/invite?token=${token}`;
  const result = { failed: false };
  const template = kind === "grant" ? grantLicense : inviteToLicense;
  await delivery.run(result, () => sendEmail(env, email, template(env.SITE_URL, link)));
  if (result.failed) {
    await db.delete(licenseInvite).where(eq(licenseInvite.id, id));
    return message("Email delivery failed. Please try again.", 502);
  }
  await db
    .update(licenseInvite)
    .set({ status: "revoked", updatedAt: now })
    .where(
      and(
        eq(licenseInvite.email, email),
        eq(licenseInvite.status, "pending"),
        ne(licenseInvite.id, id),
      ),
    );
  return Response.json({ id, email, kind }, { status: 201 });
}

async function revokeInvite(env: InviteEnv, id: string) {
  const changed = await drizzle(env.DB)
    .update(licenseInvite)
    .set({ status: "revoked", updatedAt: new Date() })
    .where(and(eq(licenseInvite.id, id), eq(licenseInvite.status, "pending")));
  return changed.meta.changes
    ? new Response(null, { status: 204 })
    : message("Only a pending invitation can be revoked.", 409);
}

export async function adminApi(request: Request, env: InviteEnv, getSession: GetSession) {
  const session = await getSession(request.headers);
  if (!session) return message("Sign in to continue.", 401);
  const [allowed] = await drizzle(env.DB)
    .select({ userId: admin.userId })
    .from(admin)
    .where(eq(admin.userId, session.user.id))
    .limit(1);
  if (!allowed) return message("Only an admin can do this.", 403);

  const url = new URL(request.url);
  const route = url.pathname.slice(adminPath.length);
  if (request.method === "GET") {
    if (route === "") return Response.json(await overview(env, url.searchParams.get("q") ?? ""));
    // The account page asks this to show its link to the admin page.
    if (route === "/access") return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  // Only the site sends an email or revokes one, so another origin cannot act for the admin.
  if (request.headers.get("Origin") !== env.SITE_URL) return new Response(null, { status: 403 });
  if (route === "/invites") {
    const body: unknown = await request.json().catch(() => null);
    const email = typeof body === "object" && body && "email" in body ? body.email : undefined;
    return sendInvite(env, session.user.id, email);
  }
  const revoke = /^\/invites\/([\w-]+)\/revoke$/.exec(route);
  if (revoke?.[1]) return revokeInvite(env, revoke[1]);
  return new Response(null, { status: 404 });
}

// Adds the license to the signed-in account when the invitation names its email. The entitlement
// takes the invitation's id, so accepting twice or after a revoked license adds nothing.
async function accept(env: InviteEnv, token: string, me: { id: string; email: string }) {
  const invite = await findInvite(env, token);
  if (!invite) return message("This invitation is not valid.", 404);
  const now = Date.now();
  const state = stateOf(invite, now);
  if (state === "accepted")
    return invite.userId === me.id
      ? Response.json({ accepted: true })
      : message("This invitation was already accepted.", 410);
  if (state !== "pending") return message("This invitation has expired.", 410);
  if (normalize(me.email) !== invite.email)
    return message("This invitation is for another email address.", 403);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE licenseInvite SET status = 'accepted', userId = ?, acceptedAt = ?, updatedAt = ?
WHERE id = ? AND status = 'pending'`,
    ).bind(me.id, now, now, invite.id),
    env.DB.prepare(
      `INSERT OR IGNORE INTO entitlement (id, userId, product, status, createdAt, updatedAt)
SELECT ?, ?, ?, 'active', ?, ?
WHERE EXISTS (SELECT 1 FROM licenseInvite WHERE id = ? AND status = 'accepted' AND userId = ?)
AND NOT EXISTS (
  SELECT 1 FROM entitlement WHERE userId = ? AND product = ? AND status = 'active'
)`,
    ).bind(invite.id, me.id, hubProduct, now, now, invite.id, me.id, me.id, hubProduct),
  ]);
  const after = await findInvite(env, token);
  return after?.status === "accepted" && after.userId === me.id
    ? Response.json({ accepted: true })
    : message("This invitation was already accepted.", 410);
}

// GET reads an invitation by its token. POST accepts it for the signed-in account.
export async function inviteApi(request: Request, env: InviteEnv, getSession: GetSession) {
  if (request.method === "GET") {
    const invite = await findInvite(env, new URL(request.url).searchParams.get("token") ?? "");
    if (!invite) return message("This invitation is not valid.", 404);
    const [account] = await drizzle(env.DB)
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, invite.email))
      .limit(1);
    return Response.json({
      email: invite.email,
      state: stateOf(invite, Date.now()),
      account: !!account,
    });
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (request.headers.get("Origin") !== env.SITE_URL) return new Response(null, { status: 403 });
  const session = await getSession(request.headers);
  if (!session) return message("Sign in to continue.", 401);
  const body: unknown = await request.json().catch(() => null);
  const token = typeof body === "object" && body && "token" in body ? body.token : undefined;
  return accept(env, typeof token === "string" ? token : "", session.user);
}
