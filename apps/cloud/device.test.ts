import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  deviceSession,
  emailLink,
  post,
  sessionCookie,
  signInFlow,
  signUp,
  testCaptcha,
  throughSite,
} from "./flow.ts";
import { localSite, startLocal } from "./local.ts";

test.for(["cloudflare", "resend"] as const)(
  "a desktop device can exchange an approved code for a bearer session with %s email",
  { timeout: 60000 },
  async (provider, { onTestFinished }) => {
    const from = "accounts@example.com";
    const messages: { from: string; to: string; subject: string; text: string }[] = [];
    let fail = false;
    const worker = await startLocal(
      crypto.randomUUID(),
      from,
      (mail) => {
        messages.push(mail);
        if (fail) throw new Error("refused");
      },
      provider,
    );
    onTestFinished(() => worker.dispose());
    const { origin } = await worker.ready;
    const email = "desktop@example.com";
    let count = 0;
    await signInFlow(origin, localSite, email, async (address) => {
      expect(messages).toHaveLength(++count);
      const message = messages.at(-1);
      expect(message).toMatchObject({ from, to: address });
      return message?.text ?? "";
    });

    const name = "Desktop";
    const password = crypto.randomUUID();
    const reset = { email, redirectTo: "/reset-password" };
    fail = true;
    const failed = await post(
      origin,
      "sign-up/email",
      {
        name,
        email: "failed@example.com",
        password,
      },
      testCaptcha,
    );
    expect(failed.status).toBe(502);
    expect(await failed.json()).toMatchObject({
      message: expect.stringContaining("delivery failed"),
    });
    expect((await post(origin, "request-password-reset", reset, testCaptcha)).status).toBe(502);
    fail = false;
    expect(
      (await post(origin, "send-verification-email", { email: "failed@example.com" }, testCaptcha))
        .status,
    ).toBe(200);
    expect(messages.at(-1)).toMatchObject({
      to: "failed@example.com",
    });
    expect(emailLink(localSite, messages.at(-1)?.text ?? "").searchParams.get("callbackURL")).toBe(
      localSite + "/sign-in?verified=1",
    );
  },
);

test("Turnstile protects sign-up and email requests but leaves sign-in open", async ({
  onTestFinished,
}) => {
  const messages: string[] = [];
  const worker = await startLocal(crypto.randomUUID(), "local@example.com", ({ to }) => {
    messages.push(to);
  });
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const user = { name: "Player", email: "player@example.com", password: crypto.randomUUID() };
  await Promise.all(
    ["sign-up/email", "request-password-reset", "send-verification-email"].map(async (path) => {
      const response = await post(origin, path, user);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "MISSING_RESPONSE" });
    }),
  );
  expect(messages).toEqual([]);
  expect((await post(origin, "sign-up/email", user, testCaptcha)).status).toBe(200);
  expect(messages).toEqual([user.email]);
  const signin = await post(origin, "sign-in/email", user);
  expect(await signin.json()).toMatchObject({ code: "EMAIL_NOT_VERIFIED" });
}, 60000);

test("a browser signed in for days still lists and signs out its devices", async ({
  onTestFinished,
}) => {
  const messages: string[] = [];
  const worker = await startLocal(crypto.randomUUID(), "local@example.com", ({ text }) => {
    messages.push(text);
  });
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const email = "player@example.com";
  const { cookie } = await signUp(origin, localSite, () => messages.at(-1), email, "Player");
  const desktop = await deviceSession(origin, localSite, cookie);
  const db = await worker.getD1Database("DB");
  const signedIn = Date.now() - 3 * 24 * 60 * 60 * 1000;
  await db.prepare("UPDATE session SET createdAt = ?").bind(signedIn).run();

  const devices = async () => {
    const response = await fetch(origin + "/api/auth/list-sessions", { headers: { cookie } });
    expect(response.status).toBe(200);
    return Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ token: Schema.String })))(
      await response.json(),
    ).map(({ token }) => token);
  };
  const listed = await devices();
  expect(listed).toHaveLength(2);
  expect(listed).toContain(desktop);
  expect((await post(origin, "revoke-session", { token: desktop }, { cookie })).status).toBe(200);
  expect(await devices()).toEqual(listed.filter((token) => token !== desktop));
}, 60000);

test("browsers reach the API only through the site", async ({ onTestFinished }) => {
  const worker = await startLocal(crypto.randomUUID(), "local@example.com", () => {});
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  await Promise.all(
    [origin + "/api/auth/get-session", origin + "/v1/config"].flatMap((path) =>
      ["GET", "OPTIONS"].map(async (method) => {
        const response = await fetch(path, { method, headers: { origin: localSite } });
        expect(response.headers.get("vary") ?? "").not.toContain("Origin");
        expect(
          [...response.headers.keys()].filter((name) => name.startsWith("access-control-")),
        ).toEqual([]);
      }),
    ),
  );
  expect(await (await fetch(origin + "/v1/config")).json()).toEqual({
    turnstileSiteKey: "1x00000000000000000000AA",
  });
  expect((await fetch(origin + "/device")).status).toBe(404);
  expect((await fetch(origin + "/reset-password")).status).toBe(404);
}, 60000);

// Cloudflare sets CF-Connecting-IP in production. Miniflare keeps a value the caller sends and
// otherwise sets the socket address, 127.0.0.1 here.
test("the API takes the client address from CF-Connecting-IP alone", async ({ onTestFinished }) => {
  const messages: string[] = [];
  const worker = await startLocal(crypto.randomUUID(), "local@example.com", ({ text }) => {
    messages.push(text);
  });
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const user = { name: "Player", email: "player@example.com", password: crypto.randomUUID() };
  expect((await post(origin, "sign-up/email", user, testCaptcha)).status).toBe(200);
  await fetch(throughSite(origin, emailLink(localSite, messages.at(-1) ?? "")), {
    redirect: "manual",
  });
  const address = async (headers: Record<string, string>) => {
    const signin = await post(origin, "sign-in/email", user, headers);
    expect(signin.status).toBe(200);
    const session = await fetch(origin + "/api/auth/get-session", {
      headers: { cookie: sessionCookie(signin) },
    });
    return Schema.decodeUnknownSync(
      Schema.Struct({ session: Schema.Struct({ ipAddress: Schema.String }) }),
    )(await session.json()).session.ipAddress;
  };
  const spoofed = "203.0.113.7";
  const edge = "198.51.100.1";
  expect(
    await address({
      "cf-connecting-ip": edge,
      "x-forwarded-for": spoofed,
      "x-real-ip": spoofed,
    }),
  ).toBe(edge);
  expect(await address({ "x-forwarded-for": spoofed, "x-real-ip": spoofed })).toBe("127.0.0.1");
}, 60000);

test("password and email endpoints are limited per visitor address", async ({ onTestFinished }) => {
  const worker = await startLocal(crypto.randomUUID(), "local@example.com", () => {});
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const guess = (address: string) =>
    post(
      origin,
      "sign-in/email",
      { email: "player@example.com", password: crypto.randomUUID() },
      { "cf-connecting-ip": address },
    );
  // Miniflare resets counters at the wall-clock minute boundary.
  async function burst(address: string) {
    const minute = Math.floor(Date.now() / 60000);
    const responses = await Promise.all(Array.from({ length: 10 }, () => guess(address)));
    expect(responses.every((response) => response.status === 401)).toBe(true);
    const limited = await guess(address);
    return minute === Math.floor(Date.now() / 60000) ? { address, limited } : undefined;
  }
  const { address, limited } = (await burst("192.0.2.1")) ?? (await burst("192.0.2.2")) ?? {};
  expect(limited?.status).toBe(429);
  expect(limited?.headers.get("retry-after")).toBe("60");
  expect(await limited?.json()).toEqual({ message: "Too many attempts. Try again in a minute." });
  expect((await guess("192.0.2.3")).status).toBe(401);
  // Each path has its own budget, so a locked-out sign-in still lets the visitor reset.
  const reset = await post(
    origin,
    "request-password-reset",
    { email: "player@example.com" },
    { ...testCaptcha, "cf-connecting-ip": address ?? "" },
  );
  expect(reset.status).toBe(200);
}, 60000);
