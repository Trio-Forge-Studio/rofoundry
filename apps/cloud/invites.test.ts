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
const Invites = Schema.Struct({
  invites: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      email: Schema.String,
      kind: Schema.String,
      state: Schema.String,
    }),
  ),
});
const License = Schema.NullOr(Schema.Literals(["purchased", "granted"]));
const Users = Schema.Struct({
  users: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      email: Schema.String,
      license: License,
      banned: Schema.Boolean,
    }),
  ),
  total: Schema.Int,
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

  const passwords = new Map<string, string>();
  const signIn = (email: string) =>
    post(origin, "sign-in/email", { email, password: passwords.get(email) });
  async function signUp(email: string) {
    const password = crypto.randomUUID();
    passwords.set(email, password);
    await post(origin, "sign-up/email", { email, name: email, password }, testCaptcha);
    await fetch(throughSite(origin, emailLink(localSite, newest(email)?.text ?? "")), {
      redirect: "manual",
    });
    return sessionCookie(await signIn(email));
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
  // Decodes only the fields a test reads.
  const admin = async <S extends Schema.Decoder<unknown>>(schema: S, path: string) =>
    Schema.decodeUnknownSync(schema)(await (await request("/v1/admin" + path, owner)).json());
  const invites = async () => (await admin(Invites, "/invites")).invites;
  const users = async (search = "") => admin(Users, "/users" + search);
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
    signIn,
    owner,
    invite,
    tokenFor,
    read,
    accept,
    license,
    admin,
    invites,
    users,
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
    expect((await cloud.request("/v1/admin/overview", cloud.owner)).status).toBe(403);
    expect((await cloud.invite("someone@example.com")).status).toBe(403);

    const { sql, params } = adminStatement(" Owner@Example.com ");
    expect(await cloud.run(sql, ...params)).toBe(1);
    expect(await cloud.run(sql, ...params)).toBe(0);
    expect((await cloud.request("/v1/admin/overview", cloud.owner)).status).toBe(200);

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
    expect(await cloud.invites()).toMatchObject([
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
    expect((await cloud.users("?q=new@")).users).toMatchObject([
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
    const [expired] = await cloud.invites();
    expect(expired).toMatchObject({ state: "expired" });

    expect((await cloud.invite("friend@example.com")).status).toBe(201);
    const third = cloud.tokenFor("friend@example.com");
    expect((await cloud.accept(third, friend)).status).toBe(200);
    expect(await cloud.license(friend)).toMatchObject({ granted: true });
    expect((await cloud.invite("friend@example.com")).status).toBe(409);

    expect((await cloud.invite("later@example.com")).status).toBe(201);
    const later = cloud.tokenFor("later@example.com");
    const [pending] = await cloud.invites();
    const revoke = (id: string) =>
      cloud.request(`/v1/admin/invites/${id}/revoke`, cloud.owner, "POST");
    expect((await revoke(pending?.id ?? "")).status).toBe(204);
    expect((await revoke(pending?.id ?? "")).status).toBe(409);
    expect(await cloud.read(later)).toMatchObject({ state: "revoked" });
  },
);

const Overview = Schema.Struct({
  accounts: Schema.Struct({ total: Schema.Int, verified: Schema.Int, week: Schema.Int }),
  licenses: Schema.Struct({ purchased: Schema.Int, granted: Schema.Int }),
  revenue: Schema.Array(
    Schema.Struct({ currency: Schema.String, amount: Schema.Int, count: Schema.Int }),
  ),
  invites: Schema.Struct({ pending: Schema.Int, accepted: Schema.Int }),
  signups: Schema.Array(Schema.Struct({ day: Schema.String, count: Schema.Int })),
  recentSales: Schema.Array(
    Schema.Struct({ email: Schema.String, amount: Schema.NullOr(Schema.Int) }),
  ),
});
const Detail = Schema.Struct({
  user: Schema.Struct({ email: Schema.String, license: License, admin: Schema.Boolean }),
  licenses: Schema.Array(
    Schema.Struct({ id: Schema.String, status: Schema.String, source: Schema.String }),
  ),
  sessions: Schema.Array(Schema.Struct({ machine: Schema.Boolean })),
  invites: Schema.Array(Schema.Struct({ state: Schema.String })),
  notes: Schema.Array(
    Schema.Struct({ id: Schema.String, text: Schema.String, author: Schema.NullOr(Schema.String) }),
  ),
});
const BanDetail = Schema.Struct({
  user: Schema.Struct({
    admin: Schema.Boolean,
    banned: Schema.Boolean,
    banReason: Schema.NullOr(Schema.String),
  }),
  sessions: Schema.Array(Schema.Struct({ impersonated: Schema.Boolean })),
});
const Sales = Schema.Struct({
  sales: Schema.Array(Schema.Struct({ email: Schema.String, status: Schema.String })),
  total: Schema.Int,
});

test(
  "the dashboard counts accounts, sales and licenses, and an admin keeps notes and revokes grants",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const { sql, params } = adminStatement("owner@example.com");
    await cloud.run(sql, ...params);
    const buyer = await cloud.signUp("buyer@example.com");
    const friend = await cloud.signUp("friend@example.com");
    // A paid Checkout, as the Stripe webhook leaves it.
    await cloud.run(
      `INSERT INTO entitlement (id, userId, product, status, checkoutSessionId, amount, currency,
  createdAt, updatedAt)
SELECT 'paid', id, 'lifetime', 'active', 'cs_local', 11999, 'eur', ?, ? FROM user
WHERE email = 'buyer@example.com'`,
      Date.now(),
      Date.now(),
    );
    await cloud.invite("friend@example.com");
    expect((await cloud.accept(cloud.tokenFor("friend@example.com"), friend)).status).toBe(200);
    await cloud.invite("later@example.com");

    const overview = await cloud.admin(Overview, "/overview");
    expect(overview.accounts).toEqual({ total: 3, verified: 3, week: 3 });
    expect(overview.licenses).toEqual({ purchased: 1, granted: 1 });
    expect(overview.revenue).toEqual([{ currency: "eur", amount: 11999, count: 1 }]);
    expect(overview.invites).toEqual({ pending: 1, accepted: 1 });
    expect(overview.signups).toHaveLength(30);
    expect(overview.signups.at(-1)?.count).toBe(3);
    expect(overview.recentSales).toEqual([{ email: "buyer@example.com", amount: 11999 }]);
    expect(await cloud.admin(Sales, "/sales")).toEqual({
      sales: [{ email: "buyer@example.com", status: "active" }],
      total: 1,
    });

    const listed = async (filter: string) =>
      (await cloud.users("?license=" + filter)).users.map((user) => user.email);
    expect(await listed("purchased")).toEqual(["buyer@example.com"]);
    expect(await listed("granted")).toEqual(["friend@example.com"]);
    expect(await listed("none")).toEqual(["owner@example.com"]);
    expect((await cloud.users()).total).toBe(3);

    const friendId =
      (await cloud.users("?q=friend")).users.find((user) => user.email === "friend@example.com")
        ?.id ?? "";
    const detail = () => cloud.admin(Detail, "/users/" + friendId);
    const before = await detail();
    expect(before.user).toEqual({ email: "friend@example.com", license: "granted", admin: false });
    expect(before.licenses).toMatchObject([{ status: "active", source: "granted" }]);
    expect(before.invites).toEqual([{ state: "accepted" }]);
    expect(before.sessions).toEqual([{ machine: false }]);
    expect((await cloud.request("/v1/admin/users/unknown", cloud.owner)).status).toBe(404);

    const note = (text: string) =>
      cloud.request(`/v1/admin/users/${friendId}/notes`, cloud.owner, "POST", { text });
    expect((await note("  ")).status).toBe(400);
    expect((await note("Met at the game jam.")).status).toBe(201);
    const [written] = (await detail()).notes;
    expect(written).toMatchObject({ text: "Met at the game jam.", author: "owner@example.com" });
    const drop = () => cloud.request(`/v1/admin/notes/${written?.id}/delete`, cloud.owner, "POST");
    expect((await drop()).status).toBe(204);
    expect((await drop()).status).toBe(404);

    // A grant can be revoked from the dashboard, a purchase cannot.
    const revoke = (id: string) =>
      cloud.request(`/v1/admin/licenses/${id}/revoke`, cloud.owner, "POST");
    expect((await revoke("paid")).status).toBe(409);
    expect((await revoke(before.licenses[0]?.id ?? "")).status).toBe(204);
    expect(await cloud.license(friend)).toBeNull();
    expect(await cloud.license(buyer)).toMatchObject({ granted: false });
    expect((await detail()).user.license).toBeNull();
  },
);

const AuthUser = Schema.Struct({ id: Schema.String, email: Schema.String });

test(
  "the admin plugin lets an admin ban, promote and sign in as an account, and nothing more",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const cloud = await start(onTestFinished);
    const friend = await cloud.signUp("friend@example.com");
    const plugin = (path: string, cookie: string, body?: object) =>
      cloud.request("/api/auth/admin/" + path, cookie, body ? "POST" : "GET", body);
    // Not an admin yet: the plugin refuses like the dashboard routes.
    expect((await plugin("list-users", cloud.owner)).status).toBe(403);
    const { sql, params } = adminStatement("owner@example.com");
    await cloud.run(sql, ...params);
    const listed = await plugin("list-users", cloud.owner);
    expect(listed.status).toBe(200);
    const { users } = Schema.decodeUnknownSync(Schema.Struct({ users: Schema.Array(AuthUser) }))(
      await listed.json(),
    );
    const friendId = users.find((user) => user.email === "friend@example.com")?.id ?? "";
    const detail = () => cloud.admin(BanDetail, "/users/" + friendId);

    // The admin role has no permission to create or delete accounts or to set a password.
    expect(
      (
        await plugin("set-user-password", cloud.owner, {
          userId: friendId,
          newPassword: "x".repeat(12),
        })
      ).status,
    ).toBe(403);
    expect((await plugin("remove-user", cloud.owner, { userId: friendId })).status).toBe(403);
    expect(
      (
        await plugin("create-user", cloud.owner, {
          email: "new@example.com",
          password: crypto.randomUUID(),
          name: "New",
        })
      ).status,
    ).toBe(403);

    // A ban signs the account out and refuses its next sign-in until the admin lifts it.
    expect(
      (await plugin("ban-user", cloud.owner, { userId: friendId, banReason: "Chargeback" })).status,
    ).toBe(200);
    expect((await cloud.request(purchasePath, friend)).status).toBe(401);
    const refused = await cloud.signIn("friend@example.com");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "BANNED_USER" });
    expect((await detail()).user).toMatchObject({ banned: true, banReason: "Chargeback" });
    expect((await cloud.users()).users.find((user) => user.id === friendId)).toMatchObject({
      banned: true,
    });
    expect((await plugin("unban-user", cloud.owner, { userId: friendId })).status).toBe(200);
    expect((await detail()).user).toMatchObject({ banned: false, banReason: null });
    const back = sessionCookie(await cloud.signIn("friend@example.com"));

    // An admin signs in as the account. Its session names the admin.
    const impersonated = await plugin("impersonate-user", cloud.owner, { userId: friendId });
    expect(impersonated.status).toBe(200);
    // The answer clears the admin's cookies before it sets the new session's, so the last value
    // of each name is the one a browser keeps.
    const kept = new Map(
      impersonated.headers.getSetCookie().map((entry) => {
        const [pair = ""] = entry.split(";");
        return [pair.slice(0, pair.indexOf("=")), pair] as const;
      }),
    );
    const asFriend = [...kept.values()].filter((pair) => !pair.endsWith("=")).join("; ");
    const session = await cloud.request("/api/auth/get-session", asFriend);
    expect(await session.json()).toMatchObject({
      user: { email: "friend@example.com" },
      session: { impersonatedBy: expect.any(String) },
    });
    expect((await detail()).sessions).toEqual(
      expect.arrayContaining([expect.objectContaining({ impersonated: true })]),
    );
    expect((await cloud.request("/v1/admin/overview", asFriend)).status).toBe(403);

    // A promoted account opens the dashboard.
    expect((await cloud.request("/v1/admin/overview", back)).status).toBe(403);
    expect(
      (await plugin("set-role", cloud.owner, { userId: friendId, role: "admin" })).status,
    ).toBe(200);
    expect((await cloud.request("/v1/admin/overview", back)).status).toBe(200);
    expect((await detail()).user).toMatchObject({ admin: true });
  },
);
