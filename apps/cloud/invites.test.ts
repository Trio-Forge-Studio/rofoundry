import { PurchaseStatus, purchasePath } from "@rofoundry/contracts/cloud";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { emailLink, post, sessionCookie, testCaptcha, throughSite } from "./flow.ts";
import { localSite, startLocal } from "./local.ts";
import { adminStatement } from "./scripts/admin.ts";

const Invite = Schema.Struct({
  email: Schema.String,
  state: Schema.Literals(["pending", "accepted", "revoked", "expired"]),
  account: Schema.Boolean,
});
const Overview = Schema.Struct({
  invites: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      email: Schema.String,
      kind: Schema.String,
      state: Schema.String,
    }),
  ),
  users: Schema.Array(
    Schema.Struct({
      email: Schema.String,
      license: Schema.NullOr(Schema.Literals(["purchased", "granted"])),
    }),
  ),
});

async function start(onTestFinished: (cleanup: () => Promise<void>) => void) {
  const mail: { to: string; subject: string; text: string }[] = [];
  const worker = await startLocal(crypto.randomUUID(), "accounts@example.com", (message) => {
    mail.push(message);
  });
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const db = await worker.getD1Database("DB");
  const newest = (to: string) => mail.findLast((message) => message.to === to);

  async function signUp(email: string) {
    const password = crypto.randomUUID();
    await post(origin, "sign-up/email", { email, name: email, password }, testCaptcha);
    await fetch(throughSite(origin, emailLink(localSite, newest(email)?.text ?? "")), {
      redirect: "manual",
    });
    return sessionCookie(await post(origin, "sign-in/email", { email, password }));
  }

  const request = (path: string, cookie: string, method = "GET", body?: object) =>
    fetch(origin + path, {
      method,
      headers: { cookie, origin: localSite, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const owner = await signUp("owner@example.com");
  const invite = (email: string, cookie = owner) =>
    request("/v1/admin/invites", cookie, "POST", { email });
  // The token from the newest email to an address.
  const tokenFor = (email: string) => {
    const link = emailLink(localSite, newest(email)?.text ?? "");
    expect(link.pathname).toBe("/invite");
    return link.searchParams.get("token") ?? "";
  };
  const read = async (token: string) => {
    const response = await fetch(origin + "/v1/invite?token=" + encodeURIComponent(token));
    return response.ok ? Schema.decodeUnknownSync(Invite)(await response.json()) : response.status;
  };
  const accept = (token: string, cookie: string) =>
    request("/v1/invite", cookie, "POST", { token });
  const license = async (cookie: string) =>
    Schema.decodeUnknownSync(PurchaseStatus)(await (await request(purchasePath, cookie)).json())
      .license;
  const overview = async (query = "") =>
    Schema.decodeUnknownSync(Overview)(
      await (await request("/v1/admin" + (query ? "?q=" + query : ""), owner)).json(),
    );
  const run = async (sql: string, ...params: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...params)
        .run()
    ).meta.changes;
  return {
    origin,
    mail,
    newest,
    signUp,
    owner,
    invite,
    tokenFor,
    read,
    accept,
    license,
    overview,
    run,
    request,
  };
}

test(
  "only an admin sees the admin routes, and only from the site",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    expect((await fetch(cloud.origin + "/v1/admin")).status).toBe(401);
    expect((await cloud.request("/v1/admin/access", cloud.owner)).status).toBe(403);
    expect((await cloud.invite("someone@example.com")).status).toBe(403);

    const { sql, params } = adminStatement(" Owner@Example.com ");
    expect(await cloud.run(sql, ...params)).toBe(1);
    expect(await cloud.run(sql, ...params)).toBe(0);
    expect((await cloud.request("/v1/admin/access", cloud.owner)).status).toBe(204);

    const foreign = await fetch(cloud.origin + "/v1/admin/invites", {
      method: "POST",
      headers: { cookie: cloud.owner, origin: "https://evil.example" },
      body: JSON.stringify({ email: "someone@example.com" }),
    });
    expect(foreign.status).toBe(403);
    expect((await cloud.invite("not an email")).status).toBe(400);
    expect(cloud.mail.filter((message) => message.to === "someone@example.com")).toEqual([]);
  },
);

test(
  "an invitation to a new address leads to an account that accepts the license",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const { sql, params } = adminStatement("owner@example.com");
    await cloud.run(sql, ...params);

    const sent = await cloud.invite(" New@Example.com ");
    expect(sent.status).toBe(201);
    expect(await sent.json()).toMatchObject({ email: "new@example.com", kind: "invite" });
    expect(cloud.newest("new@example.com")?.subject).toBe("You’re invited to Rofoundry");
    const token = cloud.tokenFor("new@example.com");
    expect(await cloud.read(token)).toEqual({
      email: "new@example.com",
      state: "pending",
      account: false,
    });
    expect(await cloud.read("unknown")).toBe(404);
    expect((await cloud.overview()).invites).toMatchObject([
      { email: "new@example.com", kind: "invite", state: "pending" },
    ]);

    // Another account cannot take it, nor can a visitor who is signed out.
    expect((await cloud.accept(token, cloud.owner)).status).toBe(403);
    expect((await cloud.accept(token, "")).status).toBe(401);

    const invitee = await cloud.signUp("new@example.com");
    expect(await cloud.read(token)).toMatchObject({ account: true });
    expect(await cloud.license(invitee)).toBeNull();
    const accepted = await cloud.accept(token, invitee);
    expect(accepted.status).toBe(200);
    expect(await cloud.license(invitee)).toMatchObject({ granted: true, amount: null });
    expect((await cloud.accept(token, invitee)).status).toBe(200);
    expect(await cloud.read(token)).toMatchObject({ state: "accepted" });
    expect((await cloud.accept(token, cloud.owner)).status).toBe(410);
    expect((await cloud.overview("new@")).users).toEqual([
      { email: "new@example.com", license: "granted" },
    ]);

    // A revoked license stays revoked: the invitation cannot add it again.
    expect(await cloud.run("UPDATE entitlement SET status = 'revoked'")).toBe(1);
    expect((await cloud.accept(token, invitee)).status).toBe(200);
    expect(await cloud.license(invitee)).toBeNull();
  },
);

test(
  "an existing account gets the grant email, and only the newest pending link works",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const { sql, params } = adminStatement("owner@example.com");
    await cloud.run(sql, ...params);
    const friend = await cloud.signUp("friend@example.com");

    expect((await cloud.invite("friend@example.com")).status).toBe(201);
    expect(cloud.newest("friend@example.com")?.subject).toBe("A Rofoundry license for you");
    const first = cloud.tokenFor("friend@example.com");
    expect(await cloud.read(first)).toMatchObject({ state: "pending", account: true });

    expect(await cloud.invite("friend@example.com").then((r) => r.json())).toMatchObject({
      kind: "grant",
    });
    const second = cloud.tokenFor("friend@example.com");
    expect(await cloud.read(first)).toMatchObject({ state: "revoked" });
    expect((await cloud.accept(first, friend)).status).toBe(410);

    // An expired link refuses, and the admin can only revoke a pending one.
    await cloud.run("UPDATE licenseInvite SET expiresAt = 0 WHERE status = 'pending'");
    expect(await cloud.read(second)).toMatchObject({ state: "expired" });
    expect((await cloud.accept(second, friend)).status).toBe(410);
    const [expired] = (await cloud.overview()).invites;
    expect(expired).toMatchObject({ state: "expired" });

    expect((await cloud.invite("friend@example.com")).status).toBe(201);
    const third = cloud.tokenFor("friend@example.com");
    expect((await cloud.accept(third, friend)).status).toBe(200);
    expect(await cloud.license(friend)).toMatchObject({ granted: true });
    expect((await cloud.invite("friend@example.com")).status).toBe(409);

    expect((await cloud.invite("later@example.com")).status).toBe(201);
    const later = cloud.tokenFor("later@example.com");
    const [pending] = (await cloud.overview()).invites;
    const revoke = (id: string) =>
      cloud.request(`/v1/admin/invites/${id}/revoke`, cloud.owner, "POST");
    expect((await revoke(pending?.id ?? "")).status).toBe(204);
    expect((await revoke(pending?.id ?? "")).status).toBe(409);
    expect(await cloud.read(later)).toMatchObject({ state: "revoked" });
  },
);
