import { hubProduct } from "@rofoundry/contracts/cloud";
import { and, eq, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { delivery, sendEmail, type EmailEnv } from "./email.ts";
import { entitlement, licenseInvite, user } from "./schema.ts";
import { grantLicense, inviteToLicense } from "./templates.ts";

export interface InviteEnv extends EmailEnv {
  DB: D1Database;
  SITE_URL: string;
}

// The site forwards it. GET reads an invitation by its token, and POST accepts it.
export const invitePath = "/v1/invite";

export const inviteLifetime = 14 * 24 * 60 * 60 * 1000;

type Session = { user: { id: string; email: string; role?: string | null | undefined } } | null;
export type GetSession = (headers: Headers) => Promise<Session>;

export const message = (text: string, status: number) =>
  Response.json({ message: text }, { status });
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

export type InviteState = "pending" | "accepted" | "revoked" | "expired";
export const stateOf = (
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

// Emails a link to the license. An address with an account gets the grant email, and any other
// address the invitation to create one. A new invitation replaces the pending one for the address.
export async function sendInvite(env: InviteEnv, invitedBy: string, address: unknown) {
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

export async function revokeInvite(env: InviteEnv, id: string) {
  const changed = await drizzle(env.DB)
    .update(licenseInvite)
    .set({ status: "revoked", updatedAt: new Date() })
    .where(and(eq(licenseInvite.id, id), eq(licenseInvite.status, "pending")));
  return changed.meta.changes
    ? new Response(null, { status: 204 })
    : message("Only a pending invitation can be revoked.", 409);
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
