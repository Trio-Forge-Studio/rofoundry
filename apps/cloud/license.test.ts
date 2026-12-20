import {
  LicenseIssued,
  LicenseRefused,
  licensePath,
  sessionDigest,
  verifyLicense,
} from "@rofoundry/contracts/cloud";
import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  deviceSession,
  emailLink,
  me,
  post,
  sessionCookie,
  testCaptcha,
  throughSite,
} from "./flow.ts";
import { localSite, startLocal } from "./local.ts";
import { licenseKeyPair } from "./runtime.ts";
import { grantStatement } from "./scripts/grant.ts";

async function start(onTestFinished: (cleanup: () => Promise<void>) => void) {
  const mail: string[] = [];
  const worker = await startLocal(
    crypto.randomUUID(),
    "accounts@example.com",
    ({ text }) => void mail.push(text),
  );
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const db = await worker.getD1Database("DB");
  const email = "owner@example.com";
  const password = crypto.randomUUID();
  await post(origin, "sign-up/email", { email, name: "Owner", password }, testCaptcha);
  await fetch(throughSite(origin, emailLink(localSite, mail.at(-1) ?? "")), { redirect: "manual" });
  const cookie = sessionCookie(await post(origin, "sign-in/email", { email, password }));
  const license = (headers: Record<string, string>) =>
    fetch(origin + licensePath, { method: "POST", headers });
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  return {
    origin,
    email,
    cookie,
    publicKey: worker.licenseKey,
    desktop: () => deviceSession(origin, localSite, cookie),
    license: (token: string) => license(bearer(token)),
    anonymous: license,
    signedIn: async (token: string) =>
      (await fetch(origin + "/v1/me", { headers: bearer(token) })).status === 200,
    signOut: (token: string) =>
      post(origin, "sign-out", {}, bearer(token)).then((response) => response.status),
    run: async (statement: { sql: string; params: readonly unknown[] }) =>
      (
        await db
          .prepare(statement.sql)
          .bind(...statement.params)
          .run()
      ).meta.changes,
  };
}

test(
  "a licensed account gets a token for its desktop session and a revoked one is refused",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const token = await cloud.desktop();
    const user = await me(cloud.origin, token);

    expect((await cloud.anonymous({})).status).toBe(401);
    expect((await cloud.anonymous({ cookie: cloud.cookie })).status).toBe(401);
    const refused = await cloud.license(token);
    expect(refused.status).toBe(403);
    expect(Schema.decodeUnknownSync(LicenseRefused)(await refused.json())).toEqual({
      purchaseUrl: localSite + "/account",
    });

    expect(await cloud.run(grantStatement("nobody@example.com"))).toBe(0);
    expect(await cloud.run(grantStatement(" Owner@Example.com "))).toBe(1);
    expect(await cloud.run(grantStatement(cloud.email))).toBe(0);

    const before = Date.now();
    const issued = await cloud.license(token);
    expect(issued.status).toBe(200);
    const license = Schema.decodeUnknownSync(LicenseIssued)(await issued.json()).token;
    const claims = await verifyLicense(license, cloud.publicKey);
    expect(claims).toMatchObject({
      sub: user.id,
      sid: await sessionDigest(token),
      products: ["lifetime"],
    });
    expect((claims?.exp ?? 0) - (claims?.iat ?? 0)).toBe(7 * 24 * 60 * 60);
    expect(await verifyLicense(license, (await licenseKeyPair()).publicKey)).toBeNull();
    const flipped = license.at(-2) === "A" ? "B" : "A";
    const tampered = license.slice(0, -2) + flipped + license.slice(-1);
    expect(await verifyLicense(tampered, cloud.publicKey)).toBeNull();

    // The token extends the desktop session far past Better Auth's seven days, and marks it active.
    const session = await fetch(cloud.origin + "/api/auth/get-session", {
      headers: { authorization: `Bearer ${token}` },
    });
    const { expiresAt, updatedAt } = Schema.decodeUnknownSync(
      Schema.Struct({
        session: Schema.Struct({ expiresAt: Schema.String, updatedAt: Schema.String }),
      }),
    )(await session.json()).session;
    expect(Date.parse(updatedAt)).toBeGreaterThanOrEqual(before);
    const days = (Date.parse(expiresAt) - before) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThan(90.1);

    expect(await cloud.run({ sql: "UPDATE entitlement SET status = 'revoked'", params: [] })).toBe(
      1,
    );
    expect((await cloud.license(token)).status).toBe(403);
    expect(await cloud.signedIn(token)).toBe(true);
  },
);

test(
  "the license covers three machines and one more signs out the least recently used",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    expect(await cloud.run(grantStatement(cloud.email))).toBe(1);
    const held = async (tokens: string[]) => Promise.all(tokens.map(cloud.signedIn));
    const join = async () => {
      const token = await cloud.desktop();
      expect((await cloud.license(token)).status).toBe(200);
      return token;
    };

    const a = await join();
    const b = await join();
    const c = await join();
    // A machine that only signed in holds no place until it asks for a license.
    const idle = await cloud.desktop();
    expect(await held([a, b, c, idle])).toEqual([true, true, true, true]);

    // `a` checks in again, so `b` is now the machine used least recently.
    expect((await cloud.license(a)).status).toBe(200);
    const d = await join();
    expect(await held([a, b, c, d])).toEqual([true, false, true, true]);
    expect((await cloud.license(b)).status).toBe(401);

    // Signing out frees a place: the next machine evicts nobody.
    expect(await cloud.signOut(c)).toBe(200);
    const e = await join();
    expect(await held([a, d, e])).toEqual([true, true, true]);
    const f = await join();
    expect(await held([a, d, e, f])).toEqual([false, true, true, true]);
  },
);
