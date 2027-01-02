import {
  Authentication,
  CloudApi,
  CloudUserId,
  CurrentUser,
  contributionPath,
  referencePath,
  licensePath,
  purchasePath,
  Unauthorized,
} from "@rofoundry/contracts/cloud";
import { telemetryPath } from "@rofoundry/contracts/telemetry";
import { communityPath } from "@rofoundry/contracts/community";
import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins/admin";
import { captcha } from "better-auth/plugins/captcha";
import { bearer } from "better-auth/plugins/bearer";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { drizzle } from "drizzle-orm/d1";
import { Effect, Layer, Redacted } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { authRateLimit, stripeWebhookPath } from "../runtime.ts";
import { purchaseStatus, startPurchase, stripeWebhook, type BillingEnv } from "./billing.ts";
import { adminApi, adminPath } from "./admin.ts";
import { delivery, sendEmail, type EmailEnv } from "./email.ts";
import { inviteApi, invitePath } from "./invites.ts";
import { issueLicense, type LicenseEnv } from "./license.ts";
import { withTracing } from "./observability.ts";
import * as schema from "./schema.ts";
import { ac, adminRole, isAdmin, roles } from "./roles.ts";
import { resetPassword, verifyEmail } from "./templates.ts";
import { postTelemetry, type TelemetryEnv } from "./telemetry.ts";
import { catalogApi, type CatalogEnv } from "./catalog.ts";

interface AccountEnv extends EmailEnv, TelemetryEnv, BillingEnv, LicenseEnv {
  BASE_URL: string;
  SITE_URL: string;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET_KEY: string;
  BETTER_AUTH_SECRET: string;
  AUTH_RATE_LIMIT: RateLimit;
}

type Env = AccountEnv & (CatalogEnv | { CATALOG?: never });

// The endpoints that check a password or send an email. Cloudflare counts their requests per
// visitor address in every isolate. Better Auth's own limiter counts in one isolate's memory.
const limitedPaths = new Set(
  [
    "sign-in/email",
    "sign-up/email",
    "change-password",
    "request-password-reset",
    "reset-password",
    "send-verification-email",
  ].map((path) => "/api/auth/" + path),
);

async function rateLimited(request: Request, env: Env, pathname: string) {
  if (request.method !== "POST" || !limitedPaths.has(pathname)) return false;
  const address = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const { success } = await env.AUTH_RATE_LIMIT.limit({ key: pathname + " " + address });
  return !success;
}

function makeAuth(env: Env) {
  return betterAuth({
    // Browsers reach the API only through the site, which forwards /api/auth/*, so emailed links
    // and the cookies they set belong to the site. The desktop app calls BASE_URL directly.
    baseURL: new URL(env.SITE_URL).origin,
    trustedOrigins: [env.SITE_URL, new URL(env.BASE_URL).origin],
    secret: env.BETTER_AUTH_SECRET,
    // Cloudflare sets CF-Connecting-IP and replaces any value a direct caller sends. When the
    // site's Worker forwards a request on the same zone, the header takes the X-Real-IP that the
    // site set to its visitor's address.
    // The site asks for a session only when it sees Better Auth's default session cookie name
    // (sessionCookie in apps/web), so a custom name or prefix here would sign everyone out of it.
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: { enabled: false },
    // By default Better Auth refuses to list an account's devices a day after the browser signed
    // in, and the account page shows that list. Deleting an account relies on the same check when
    // no password is sent, so ask for the password there if that endpoint is ever turned on.
    session: { freshAge: 0 },
    database: drizzleAdapter(drizzle(env.DB), { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      sendResetPassword: ({ user, url }) => {
        const link = new URL(url);
        const callback = link.searchParams.get("callbackURL") || "/reset-password";
        link.searchParams.set("callbackURL", new URL(callback, env.SITE_URL).href);
        return sendEmail(env, user.email, resetPassword(env.SITE_URL, link.href));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: ({ user, url }) => {
        const link = new URL(url);
        const callback = link.searchParams.get("callbackURL");
        const page = new URL(!callback || callback === "/" ? "/sign-in" : callback, env.SITE_URL);
        page.searchParams.set("verified", "1");
        link.searchParams.set("callbackURL", page.href);
        return sendEmail(env, user.email, verifyEmail(env.SITE_URL, link.href));
      },
    },
    plugins: [
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: env.TURNSTILE_SECRET_KEY,
        endpoints: ["/sign-up/email", "/request-password-reset", "/send-verification-email"],
      }),
      deviceAuthorization({
        verificationUri: env.SITE_URL + "/device",
        expiresIn: "10m",
        validateClient: (id) => id === "rofoundry-desktop",
      }),
      bearer(),
      admin({
        ac,
        roles,
        adminRoles: [adminRole],
        defaultRole: "user",
        // An admin who signs in as an account to see what it sees keeps that session an hour.
        impersonationSessionDuration: 60 * 60,
      }),
    ],
  });
}

function api(auth: ReturnType<typeof makeAuth>, turnstileSiteKey: string) {
  const handlers = HttpApiBuilder.group(CloudApi, "cloud", (group) =>
    group
      .handle("config", () => Effect.succeed({ turnstileSiteKey }))
      .handle("health", () => Effect.succeed({ status: "ok" as const }))
      .handle("me", () => Effect.service(CurrentUser)),
  );
  const authentication = Layer.succeed(
    Authentication,
    Authentication.of({
      bearer: Effect.fn(function* (next, { credential }) {
        const token = Redacted.value(credential);
        if (!token) return yield* new Unauthorized();
        const session = yield* Effect.promise(() =>
          auth.api.getSession({
            headers: { authorization: `Bearer ${token}` },
          }),
        );
        if (!session) return yield* new Unauthorized();
        const { id, email, name } = session.user;
        return yield* Effect.provideService(next, CurrentUser, {
          id: CloudUserId.make(id),
          email,
          name,
        });
      }),
    }),
  );
  return HttpRouter.toWebHandler(
    HttpApiBuilder.layer(CloudApi).pipe(
      Layer.provide(handlers),
      Layer.provide(authentication),
      Layer.provide(HttpServer.layerServices),
    ),
    { disableLogger: true },
  );
}

async function purchase(request: Request, env: Env, auth: ReturnType<typeof makeAuth>) {
  // This answer carries no cookie, so only the site's session read refreshes the session.
  const session = await auth.api.getSession({
    headers: request.headers,
    query: { disableRefresh: true },
  });
  if (!session) return Response.json({ message: "Sign in to continue." }, { status: 401 });
  if (request.method === "GET") return Response.json(await purchaseStatus(env, session.user.id));
  if (request.method !== "POST") return new Response(null, { status: 405 });
  // Only the site starts a Checkout, so another origin cannot start one for the user.
  if (request.headers.get("Origin") !== env.SITE_URL) return new Response(null, { status: 403 });
  return startPurchase(env, session.user);
}

// Only a bearer session gets a license, so each token belongs to one signed-in desktop.
async function license(request: Request, env: Env, auth: ReturnType<typeof makeAuth>) {
  const authorization = request.headers.get("authorization") ?? "";
  const current = await auth.api.getSession({ headers: new Headers({ authorization }) });
  if (!current) return Response.json({ message: "Sign in to continue." }, { status: 401 });
  return issueLicense(env, current.session);
}

let auth: ReturnType<typeof makeAuth>;
let router: ReturnType<typeof api>;

export default {
  fetch: withTracing(async (request: Request, env: Env, attributes) => {
    const { pathname } = new URL(request.url);
    if (pathname === telemetryPath && request.method === "POST")
      return postTelemetry(request, env, attributes);
    if (pathname === stripeWebhookPath && request.method === "POST")
      return stripeWebhook(request, env);
    auth ??= makeAuth(env);
    if (
      pathname === contributionPath ||
      pathname === referencePath ||
      pathname.startsWith(communityPath + "/")
    ) {
      if (!env.CATALOG) return new Response(null, { status: 404 });
      const authorization = request.headers.get("authorization") ?? "";
      const session = await auth.api.getSession({ headers: new Headers({ authorization }) });
      if (!session) return new Response(null, { status: 401 });
      return catalogApi(request, env, session.user.id, isAdmin(session.user.role));
    }
    if (pathname === licensePath && request.method === "POST") return license(request, env, auth);
    router ??= api(auth, env.TURNSTILE_SITE_KEY);
    if (pathname === purchasePath) return purchase(request, env, auth);
    const getSession = (headers: Headers) => auth.api.getSession({ headers });
    if (pathname === invitePath) return inviteApi(request, env, getSession);
    if (pathname === adminPath || pathname.startsWith(adminPath + "/"))
      return adminApi(request, env, getSession);
    if (!pathname.startsWith("/api/auth/")) return router.handler(request);
    if (await rateLimited(request, env, pathname)) {
      return Response.json(
        { message: "Too many attempts. Try again in a minute." },
        { status: 429, headers: { "Retry-After": String(authRateLimit.simple.period) } },
      );
    }
    const result = { failed: false };
    const response = await delivery.run(result, () => auth.handler(request));
    return result.failed
      ? Response.json({ message: "Email delivery failed. Please try again." }, { status: 502 })
      : response;
  }),
};
