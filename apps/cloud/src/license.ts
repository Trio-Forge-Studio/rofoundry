import {
  hubProduct,
  type LicenseClaims,
  sessionDigest,
  signLicense,
} from "@rofoundry/contracts/cloud";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { entitlement, environment, session } from "./schema.ts";

export interface LicenseEnv {
  DB: D1Database;
  SITE_URL: string;
  LICENSE_SIGNING_KEY?: string;
}

const day = 24 * 60 * 60 * 1000;
// A hub runs this long without reaching the Worker, and a refunded hub that stays offline does too.
export const tokenLifetime = 7 * day;
// Each token extends its desktop session, so a hub stays signed in through a long break.
export const sessionLifetime = 90 * day;
export const machineLimit = 3;

export async function issueLicense(
  env: LicenseEnv,
  current: { id: string; token: string; userId: string },
) {
  // A stage without the key issues nothing, and a hub treats that as an unreachable Worker.
  if (!env.LICENSE_SIGNING_KEY)
    return Response.json({ message: "Licenses are not open yet." }, { status: 503 });
  const db = drizzle(env.DB);
  const owned = await db
    .select({ product: entitlement.product })
    .from(entitlement)
    .where(and(eq(entitlement.userId, current.userId), eq(entitlement.status, "active")));
  const products = [...new Set(owned.map((row) => row.product))];
  if (!products.includes(hubProduct))
    return Response.json({ purchaseUrl: env.SITE_URL + "/account" }, { status: 403 });

  const now = Date.now();
  const seen = new Date(now);
  const evicted = db
    .select({ sessionId: environment.sessionId })
    .from(environment)
    .where(and(eq(environment.userId, current.userId), ne(environment.sessionId, current.id)))
    .orderBy(desc(environment.lastSeenAt))
    // SQLite takes an offset only after a limit, and -1 means no limit.
    .limit(-1)
    .offset(machineLimit - 1);
  // One batch is one transaction, so machines that ask at once never sign out too many.
  await db.batch([
    db
      .insert(environment)
      .values({ sessionId: current.id, userId: current.userId, createdAt: seen, lastSeenAt: seen })
      .onConflictDoUpdate({ target: environment.sessionId, set: { lastSeenAt: seen } }),
    db
      .update(session)
      .set({ expiresAt: new Date(now + sessionLifetime), updatedAt: seen })
      .where(eq(session.id, current.id)),
    // One more machine than the limit signs out the machine used least recently.
    db.delete(session).where(inArray(session.id, evicted)),
  ]);

  const claims: LicenseClaims = {
    sub: current.userId,
    sid: await sessionDigest(current.token),
    products,
    iat: Math.floor(now / 1000),
    exp: Math.floor((now + tokenLifetime) / 1000),
  };
  return Response.json({ token: await signLicense(claims, env.LICENSE_SIGNING_KEY) });
}
