import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, request as forward } from "node:http";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { chromium, type Page } from "playwright-core";
import { preview } from "vite-plus";
import { fakeStripe } from "../cloud/fake-stripe.ts";
import { approvedToken, emailLink, issueCode, me } from "../cloud/flow.ts";
import { localPort, startLocal } from "../cloud/local.ts";
import { adminStatement } from "../cloud/scripts/admin.ts";

const port = await localPort();
const site = "http://127.0.0.1:" + port;
const apiPort = await localPort();
const origin = "http://127.0.0.1:" + apiPort;
// The site reaches the Worker through this port, which records each session and purchase read.
const gatewayPort = await localPort();
const gateway = "http://127.0.0.1:" + gatewayPort;
const sessionPath = "/api/auth/get-session";
const purchasePath = "/v1/purchase";
const reads: { path: string; cookie: string | undefined; start: number; end: number }[] = [];
// A check can slow every session read down, or make every purchase read fail.
const gate = { slowSession: false, failPurchase: false };
const email = "player@example.com";
const messages: string[] = [];
// The emails to the address the admin invites.
const friend = "friend@example.com";
const invited: string[] = [];
// Checkout returns the buyer at once, as if they had paid on Stripe's page.
const stripe = fakeStripe(site + "/account?purchase=complete");

await using cleanup = new AsyncDisposableStack();
const proxy = createServer(async (request, response) => {
  const { url, method, headers } = request;
  if (method === "GET" && (url === sessionPath || url === purchasePath)) {
    const read = { path: url, cookie: headers.cookie, start: performance.now(), end: Infinity };
    reads.push(read);
    response.once("close", () => (read.end = performance.now()));
    if (url === sessionPath && gate.slowSession) await delay(200);
    if (url === purchasePath && gate.failPurchase) {
      response.writeHead(500).end();
      return;
    }
  }
  const call = forward(origin + url, { method, headers }, (answer) => {
    response.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(response);
  });
  call.on("error", () => response.destroy());
  request.pipe(call);
}).listen(gatewayPort, "127.0.0.1");
cleanup.defer(() => {
  proxy.close();
  proxy.closeAllConnections();
});
// The reads that the site made with exactly these cookies. A check adds a cookie of its own, so the
// other page loads do not count.
const readsWith = (cookie: string, path: string) =>
  reads.filter((read) => read.cookie === cookie && read.path === path);
// The build only needs the Worker's address, so it runs while the Worker starts and the browser
// downloads. A browser that is already there takes no time.
const run = promisify(execFile);
const [worker] = await Promise.all([
  startLocal(
    crypto.randomUUID(),
    "accounts@example.com",
    (mail) => {
      if (mail.to === friend) {
        invited.push(mail.text);
      } else {
        assert.equal(mail.to, email);
        messages.push(mail.text);
      }
    },
    "cloudflare",
    {},
    site,
    stripe.local,
    undefined,
    apiPort,
  ).then((started) => {
    cleanup.defer(() => started.dispose());
    return started;
  }),
  run("vp", ["build"], {
    env: { ...process.env, ROFOUNDRY_AUTH_SMOKE: "1", API_ORIGIN: gateway },
  }),
  run("vp", ["exec", "playwright-core", "install", "chromium", "--only-shell"]),
]);
assert.equal((await worker.ready).origin, origin);
// The build above records its output in .wrangler/deploy, and the Cloudflare plugin serves it.
const server = await preview({
  preview: { host: "127.0.0.1", port, strictPort: true },
  logLevel: "error",
});
cleanup.defer(() => server.close());
// Plain requests, as a browser without JavaScript or a crawler makes them.
const get = (path: string, cookie?: string) =>
  fetch(site + path, {
    redirect: "manual",
    headers: { accept: "text/html", ...(cookie ? { cookie } : {}) },
  });
// No cache may keep a page the server rendered for one visitor.
const noStore = (response: Response, path: string) =>
  assert.equal(response.headers.get("cache-control"), "private, no-store", path);
async function rendered(path: string, cookie?: string) {
  const response = await get(path, cookie);
  assert.equal(response.status, 200, path);
  noStore(response, path);
  return response.text();
}
// The server answers before any page renders.
async function redirected(path: string, cookie?: string) {
  const response = await get(path, cookie);
  assert.equal(response.status, 307, path);
  noStore(response, path);
  return new URL(response.headers.get("location") ?? "", site);
}
const signInTo = (location: URL, next: string) => {
  assert.equal(location.origin + location.pathname, site + "/sign-in");
  assert.equal(location.searchParams.get("next"), next);
};
const accountLink = /<a\b[^>]*\bhref="\/account"[^>]*>Account<\/a>/;
const signInLink = /<a\b[^>]*\bhref="\/sign-in"[^>]*>Sign in<\/a>/;
function signedOutHeader(html: string) {
  assert.match(html, signInLink);
  assert.doesNotMatch(html, accountLink);
}
// A device code of digits around an E must stay a string. A search parser that reads it as a number
// turns 234567E8 into 23456700000000.
const numericCode = "234567E8";
const numericDevice = "/device?user_code=" + numericCode;
const paths = ["sign-up", "sign-in", "forgot-password", "reset-password"];
await Promise.all(
  paths.map(async (path) => assert.match(await rendered("/" + path), /Rofoundry account/)),
);
signedOutHeader(await rendered("/"));
assert.doesNotMatch(await rendered("/sign-in"), /challenges\.cloudflare\.com/);
signInTo(await redirected("/account"), "/account");
signInTo(await redirected("/device"), "/device");
signInTo(await redirected(numericDevice), numericDevice);
{
  // Only Better Auth's session cookie makes the site ask the Worker for a session or a purchase.
  const anonymous = [
    "locale=en-US",
    "better-auth.dont_remember=true.x; better-auth.admin_session=x.x",
    "__Secure-better-auth.dont_remember=true.x; __Secure-better-auth.admin_session=x.x",
  ];
  await Promise.all(
    anonymous.map(async (cookie) => {
      signedOutHeader(await rendered("/", cookie));
      signInTo(await redirected("/account", cookie), "/account");
    }),
  );
  assert.equal(reads.length, 0, "The site asked the Worker without a session cookie");
  const named = ["better-auth.session_token=x.x", "__Secure-better-auth.session_token=x.x"];
  const asked = named.flatMap((cookie) => [
    cookie,
    cookie + "; locale=en-US",
    "locale=en-US; " + cookie,
    "a=1; " + cookie + "; locale=en-US",
  ]);
  await Promise.all(asked.map(async (cookie) => signedOutHeader(await rendered("/", cookie))));
  // Once each, in the order the requests happened to arrive.
  assert.equal(reads.length, asked.length);
  assert.deepEqual(new Set(reads.map((read) => read.cookie)), new Set(asked));
}
console.log("Signed out, direct loads render", paths.join(", "), "and redirect account pages");
// This smoke passes through the home page but never looks at its game, which a runner without a GPU
// takes seconds to start on each visit. smoke.ts covers the game.
await using browser = await chromium.launch({ args: ["--disable-gpu", "--disable-3d-apis"] });
const reducedMotion = "reduce";
await using page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
page.setDefaultTimeout(10000);
const errors: string[] = [];
const config = site + "/v1/config";
const signInEndpoint = site + "/api/auth/sign-in/email";
let checks = 0;
// The browser talks only to the site, which forwards the API routes.
const apiRequests: string[] = [];
page.on("request", (request) => {
  const url = request.url();
  if (url === config) checks++;
  if (url.startsWith(origin) || url.startsWith(gateway)) apiRequests.push(url);
});
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  // Signing in before verification deliberately returns 403.
  if (message.location().url === signInEndpoint && message.text().includes("403")) return;
  // The admin page answers 404 to an account that is not an admin.
  if (message.location().url === site + "/admin" && message.text().includes("404")) return;
  if (message.type() === "error") errors.push(message.text());
});
const input = (name: string) => page.getByLabel(name, { exact: true });
const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
const link = (name: string) => page.getByRole("link", { name, exact: true }).click();
// The home page's menu on a phone. A click before React has the page does nothing.
async function openMenu() {
  await page.locator("[data-picture=live], [data-picture=off]").waitFor();
  await click("Menu");
}
// Cloudflare's test widget waits two seconds before it passes. The first sign-up uses it, and later
// challenges use this stand-in, which passes at once with the same token. The Worker still sends
// every token to Cloudflare.
const challenge = "https://challenges.cloudflare.com/";
const standIn = `window.turnstile = {
  render(element, { callback }) {
    const frame = document.createElement("iframe");
    frame.id = crypto.randomUUID();
    frame.src = "${challenge}stand-in";
    frame.addEventListener("load", () => callback("XXXX.DUMMY.TOKEN.XXXX"));
    element.append(frame);
    return frame.id;
  },
  remove: (id) => document.getElementById(id)?.remove(),
};`;
const standInChallenges = (tab: Page) =>
  tab.route(challenge + "**", (route) =>
    route.fulfill(
      route.request().resourceType() === "script"
        ? { contentType: "text/javascript", body: standIn }
        : { contentType: "text/html", body: "" },
    ),
  );
const visible = (text: string) => page.getByText(text, { exact: true }).first().waitFor();
// Links inside the site swap the page in place, so the old page stays until the new one renders.
const heading = (name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
const hasChallenge = () => page.frames().some((frame) => frame.url().startsWith(challenge));
async function shot(name: string, layout: "mobile" | "desktop" = "mobile", tab = page) {
  const desktop = layout === "desktop";
  if (name === "sign-up" || name === "forgot-password") {
    await tab.locator('button[type="submit"]:enabled').waitFor();
    assert(hasChallenge());
  }
  await tab.evaluate(() => document.fonts.ready.then(() => undefined));
  assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
  const path = resolve("../../.headless/auth", name + (desktop ? "-desktop.png" : ".png"));
  await tab.screenshot({ path, fullPage: true, animations: "disabled" });
  console.log(path);
}
async function checkPasswordVisibility() {
  const password = input("Password");
  await input("Email").focus();
  await page.keyboard.press("Tab");
  assert(await password.evaluate((node) => node === document.activeElement));
  assert.equal(await password.getAttribute("type"), "password");
  await password.fill("example only");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  assert.equal(await password.getAttribute("type"), "text");
  await click("Hide password");
  assert.equal(await password.getAttribute("type"), "password");
  assert.equal(await password.inputValue(), "example only");
  await password.clear();
}
async function signIn(password: string) {
  await input("Email").fill(email);
  await input("Password").fill(password);
  await click("Sign in");
}
async function resend() {
  const before = checks;
  const request = page.waitForRequest(site + "/api/auth/send-verification-email");
  await click("Resend verification email");
  assert(await (await request).headerValue("x-captcha-response"));
  await visible("Check your email for a new link.");
  assert.equal(checks, before + 1);
  assert(!hasChallenge());
}
async function signOut() {
  await click("Sign out");
  await page.waitForURL(site + "/");
  await openMenu();
  await link("Sign in");
  await heading("Welcome back");
}
const password = crypto.randomUUID();
await page.goto(site + "/account");

await page.waitForURL(
  (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/account",
);
await input("Email").waitFor();
await shot("sign-in", "desktop");
await checkPasswordVisibility();
await link("Create an account");
await heading("Create an account");
await shot("sign-up", "desktop");
await page.setViewportSize({ width: 360, height: 800 });
await checkPasswordVisibility();
await input("Name").fill("Player");
await input("Email").fill(email);
await shot("sign-up");
await input("Password").fill(password);
await click("Create account");
await visible("Check your email");
assert.equal(messages.length, 1);
await shot("check-email");
assert.equal(checks, 1, "Only sign-up should have requested a challenge");
assert(!hasChallenge());
await resend();
assert.equal(messages.length, 2);

await link("Sign in");
await heading("Welcome back");
// Sign-up loaded the Turnstile script into this document, so sign-in starts from a full load.
await standInChallenges(page);
await page.reload();
const unverified = page.waitForResponse(signInEndpoint);
await signIn(password);
assert.equal((await unverified).status(), 403);
await visible("Verify your email before signing in.");
await shot("unverified");
assert.equal(checks, 2, "Offering to resend on sign-in must not start a challenge");
assert.equal(await page.locator('script[src^="https://challenges.cloudflare.com/"]').count(), 0);
assert(!hasChallenge());

// A failed check must leave the resend available without sending any mail.
const failedCheck = Promise.withResolvers<void>();
await page.route(
  config,
  async (route) => {
    await failedCheck.promise;
    await route.fulfill({ json: {} });
  },
  { times: 1 },
);
const resendButton = page.getByRole("button", { name: /Resend verification email/ });
await resendButton.scrollIntoViewIfNeeded();
const position = await resendButton.boundingBox();
await resendButton.click();
const disabled = await resendButton.isDisabled();
const checkingPosition = await resendButton.boundingBox();
failedCheck.resolve();
assert(disabled);
assert.deepEqual(checkingPosition, position);
await page.getByText(/^Could not load the security check/).waitFor();
assert.equal(messages.length, 2);
await resend();
assert.equal(messages.length, 3);
messages.splice(0, 2);
// Emailed links point at the site, which forwards them to the API.
await page.goto(emailLink(site, messages.shift() ?? "").href);
await visible("Email verified");
assert.equal(new URL(page.url()).searchParams.get("next"), "/account");
await shot("sign-in");
const signedInResponse = page.waitForResponse(signInEndpoint);
await signIn(password);
await visible("Player");
await visible(email);
// The site's own response sets the session cookie, for the site's host only.
assert.match((await (await signedInResponse).headerValue("set-cookie")) ?? "", /session_token=/);
async function readSession(tab = page) {
  const cookies = await tab.context().cookies(site);
  const cookie = cookies.find((entry) => entry.name.endsWith("session_token"));
  assert(cookie, "Missing session cookie");
  assert.equal(cookie.domain, new URL(site).hostname);
  assert(cookie.httpOnly);
  // Better Auth's cookie holds <token>.<signature>.
  const token = decodeURIComponent(cookie.value).split(".")[0] ?? "";
  assert(token.length >= 16);
  return { cookie: cookie.name + "=" + cookie.value, token };
}
const session = await readSession();
await visible("This browser");
assert.equal(await page.getByRole("button", { name: "Sign out other devices" }).count(), 0);
await page.getByRole("button", { name: "Buy the lifetime license" }).waitFor();
await shot("account");
await click("Buy the lifetime license");
await page.waitForURL(site + "/account?purchase=complete");
await visible("Confirming your payment…");
stripe.pay();
const checkout = { id: stripe.state.session.id, object: "checkout.session" };
const paid = await stripe.deliver(origin, "evt_paid", "checkout.session.completed", checkout);
assert.equal(paid.status, 200);
await visible("Rofoundry is yours.");
await page.getByText(/^Lifetime license, purchased on/).waitFor();
assert.equal(
  await page.getByRole("link", { name: "Download for Windows" }).getAttribute("href"),
  "https://download.rofoundry.com/win/Rofoundry-Setup-x64.exe",
);
assert.equal(
  await page.getByRole("link", { name: "Receipt" }).getAttribute("href"),
  "https://pay.stripe.com/receipts/local",
);
assert(await page.getByRole("button", { name: "Delete account" }).isDisabled());
await shot("purchased");
// The account page in French, with French dates and money. The saved language stays English.
await page.goto(site + "/fr-FR/account");
await visible("Player");
await visible("Rofoundry est à vous.");
await visible("Télécharger pour Windows");
await visible("Ce navigateur");
assert.equal(await page.locator("html").getAttribute("lang"), "fr-FR");
await shot("purchased-fr");
await page.goto(site + "/account");
await visible("Rofoundry is yours.");
await page.setViewportSize({ width: 1280, height: 900 });
await shot("purchased", "desktop");
await page.setViewportSize({ width: 360, height: 800 });
{
  // The server renders the navbar for the session, so it is right before any script runs.
  const home = await rendered("/", session.cookie);
  assert.match(home, accountLink);
  assert.doesNotMatch(home, signInLink);
  assert.equal((await redirected("/sign-in", session.cookie)).href, site + "/account");
  assert.equal((await redirected("/sign-up", session.cookie)).href, site + "/account");
  const next = "/sign-in?next=" + encodeURIComponent(numericDevice);
  assert.equal((await redirected(next, session.cookie)).href, site + numericDevice);
  assert((await rendered("/account", "locale=en-US; " + session.cookie)).includes(email));
  // The page carries the session's user, never its token.
  const pages = ["/", "/account", "/account?purchase=complete", "/device", numericDevice];
  await Promise.all(
    pages.map(async (path) => {
      const html = await rendered(path, session.cookie);
      assert(!html.includes(session.token), "Session token in " + path);
    }),
  );
}
{
  // The account page asks for the session and the purchase once each, and at the same time.
  gate.slowSession = true;
  await Promise.all(
    ["/account", "/fr-FR/account"].map(async (path) => {
      const cookie = session.cookie + "; load=" + path;
      await rendered(path, cookie);
      const [asked, ...again] = readsWith(cookie, sessionPath);
      const [bought, ...twice] = readsWith(cookie, purchasePath);
      assert(asked && bought, path);
      assert.equal(again.length + twice.length, 0, path);
      assert(bought.start < asked.end, path + " waited for the session");
    }),
  );
  gate.slowSession = false;
  const cookie = session.cookie + "; load=other";
  const others = ["/", "/fr-FR", "/privacy-policy", "/device", "/sign-in"];
  await Promise.all(others.map(async (path) => (await get(path, cookie)).text()));
  assert.equal(readsWith(cookie, sessionPath).length, others.length);
  assert.equal(readsWith(cookie, purchasePath).length, 0, "Only the account page reads a purchase");
  // The page still renders when the purchase read fails, and says so.
  const failure = /<p role="alert">Could not reach Rofoundry\./;
  assert.doesNotMatch(await rendered("/account", session.cookie), failure);
  gate.failPurchase = true;
  const failed = await rendered("/account", session.cookie);
  gate.failPurchase = false;
  assert(failed.includes(email));
  assert.match(failed, failure);
}
await page.goto(site + "/");
await page.evaluate(() => Object.assign(window, { stayed: true }));
await openMenu();
await link("Account");
await page.waitForURL(site + "/account");
await visible(email);
assert(await page.evaluate(() => "stayed" in window), "Account must open without a page load");
await page.goto(site + "/sign-in?next=//example.invalid");
await page.waitForURL(site + "/account");
await click("Edit");
await input("Name").fill("Builder");
await click("Save name");
await visible("Builder");
assert.equal(await input("Name").count(), 0);
{
  // Start names a built server function by the SHA-256 of its file and handler, and refuses a
  // call that does not come from the site's own origin.
  const id = createHash("sha256")
    .update("src/session.ts--getSession_createServerFn_handler")
    .digest("hex");
  const response = await fetch(site + "/_serverFn/" + id, {
    headers: { origin: site, cookie: session.cookie, "x-tsr-serverfn": "true" },
  });
  assert.equal(response.status, 200);
  const body = await response.text();
  assert(body.includes(email), "The session server function answered without the user");
  assert(!body.includes(session.token), "Session token in the session server function");
}
const changed = crypto.randomUUID();
await click("Change");
await input("Current password").fill(password);
await input("New password").fill(changed);
await input("Sign out other devices").uncheck();
const changeRequest = page.waitForRequest(site + "/api/auth/change-password");
await click("Change password");
assert.equal((await changeRequest).postDataJSON().revokeOtherSessions, false);
await visible("Password changed.");
assert.equal(await input("Current password").count(), 0);
await signOut();
await signIn(changed);
await visible("Builder");
const ended = (await readSession()).cookie;
await signOut();
// A cookie from a session that ended renders the signed-out navbar and redirects like none.
signedOutHeader(await rendered("/", ended));
signInTo(await redirected("/account", ended), "/account");
// The site passes on the cookies that the Worker clears, on a page and on a redirect. The redirect
// carries nothing else.
await Promise.all(
  ["/", "/account"].map(async (path) => {
    const response = await get(path, ended);
    assert(
      response.headers.getSetCookie().some((value) => /session_token=;.*Max-Age=0/.test(value)),
      path,
    );
    if (path === "/account") assert.equal(await response.text(), "");
  }),
);
await link("Forgot password?");
await heading("Forgot password?");
await input("Email").fill(email);
await shot("forgot-password");
await click("Send reset link");
await visible("If you have an account, check your email for a reset link.");
assert.equal(await input("Email").inputValue(), "");
await page.locator('button[type="submit"]:enabled').waitFor();
assert(hasChallenge());
await page.goto(emailLink(site, messages.shift() ?? "").href);
const reset = crypto.randomUUID();
await input("New password").waitFor();
await shot("reset-password");
await input("New password").fill(reset);
await input("Confirm password").fill("mismatch");
await click("Reset password");
await visible("The passwords do not match.");
await page.locator('[role="alert"]:focus').waitFor();
assert.equal(await input("Confirm password").getAttribute("aria-invalid"), "true");
assert.equal(await input("New password").inputValue(), reset);
await shot("password-mismatch");
await input("New password").fill("mismatch");
await page.getByRole("alert").waitFor({ state: "hidden" });
await input("New password").fill(reset);
await visible("The passwords do not match.");
assert(await input("New password").evaluate((node) => node === document.activeElement));
await input("Confirm password").fill(reset);
await page.getByRole("alert").waitFor({ state: "hidden" });
await click("Reset password");
await visible("Password reset");
// No issued code can be chosen, so the API's answer for this one is faked. Signing in from the
// device link must return to the device page with the code as it was.
const isNumericCode = (url: URL) =>
  url.pathname === "/api/auth/device" && url.searchParams.get("user_code") === numericCode;
const pending = { user_code: numericCode, client_id: "rofoundry-desktop", status: "pending" };
await page.route(isNumericCode, (route) => route.fulfill({ json: pending }));
await page.goto(site + numericDevice);
await page.waitForURL((url) => url.pathname === "/sign-in");
assert.equal(new URL(page.url()).searchParams.get("next"), numericDevice);
await signIn(reset);
await page.waitForURL(site + numericDevice);
await visible(numericCode);
await page.unroute(isNumericCode);
const code = await issueCode(origin, site);
await page.goto(code.verification_uri_complete);
await visible(code.user_code);
await shot("device");
await page.setViewportSize({ width: 1280, height: 900 });
await shot("device", "desktop");
await click("Approve");
await heading("Device approved.");
await shot("device-approved", "desktop");
await page.setViewportSize({ width: 360, height: 800 });
const token = await approvedToken(origin, code.device_code);
const user = await me(origin, token);
assert.equal(user.email, email);
assert.equal(user.name, "Builder");
// The approved desktop is listed on the account page, and signing it out ends its session.
await page.goto(site + "/account");
await visible("Rofoundry desktop");
await page.setViewportSize({ width: 1280, height: 900 });
await shot("devices", "desktop");
await page.setViewportSize({ width: 360, height: 800 });
await click("Sign out Rofoundry desktop");
await page.getByText("Rofoundry desktop", { exact: true }).waitFor({ state: "detached" });
const revoked = await fetch(origin + "/v1/me", { headers: { authorization: `Bearer ${token}` } });
assert.equal(revoked.status, 401);
const denied = await issueCode(origin, site);
await page.goto(site + "/device");
await input("Device code").fill(denied.user_code);
await click("Check code");
await visible(denied.user_code);
await click("Deny");
await heading("Device denied.");

// The admin page exists only for an admin. An admin sends a license to an address with no account.
await page.goto(site + "/account");
await visible("Builder");
assert.equal(await page.getByRole("link", { name: "Admin", exact: true }).count(), 0);
await page.goto(site + "/admin");
await visible("This page does not exist.");
{
  const db = await worker.getD1Database("DB");
  const { sql, params } = adminStatement(email);
  assert.equal(
    (
      await db
        .prepare(sql)
        .bind(...params)
        .run()
    ).meta.changes,
    1,
  );
}
await page.goto(site + "/account");
await link("Admin");
await heading("Overview");
await visible("Accounts");
const nav = (name: string) =>
  page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name, exact: true }).click();
await nav("Invitations");
await heading("Invitations");
await visible("No invitations.");
await input("Email").fill(friend);
await click("Send");
await visible(`Invitation sent to ${friend}.`);
await page.getByRole("cell", { name: "Pending", exact: true }).waitFor();
assert.equal(invited.length, 1);
await page.setViewportSize({ width: 1280, height: 900 });
await shot("admin-invitations", "desktop");
await page.setViewportSize({ width: 360, height: 800 });
await shot("admin-invitations");

// The invited friend opens the link signed out, creates the account and accepts the license.
{
  await using guest = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion,
  });
  guest.setDefaultTimeout(10000);
  await standInChallenges(guest);
  guest.on("pageerror", (error) => errors.push(error.message));
  const button = (name: string) => guest.getByRole("button", { name, exact: true });
  const title = (name: string) =>
    guest.getByRole("heading", { level: 1, name, exact: true }).waitFor();
  const invitation = emailLink(site, invited.shift() ?? "");
  assert.equal(invitation.pathname, "/invite");
  await guest.goto(invitation.href);
  await title("A Rofoundry license for you");
  await guest.getByText(`A lifetime license for ${friend}.`, { exact: true }).waitFor();
  await shot("invite", "desktop", guest);
  await guest.getByRole("link", { name: "Create your account", exact: true }).click();
  await title("Create an account");
  assert.equal(await guest.getByLabel("Email", { exact: true }).inputValue(), friend);
  const friendPassword = crypto.randomUUID();
  await guest.getByLabel("Name", { exact: true }).fill("Friend");
  await guest.getByLabel("Password", { exact: true }).fill(friendPassword);
  await button("Create account").click();
  await guest.getByText("Check your email", { exact: true }).waitFor();
  await guest.goto(emailLink(site, invited.shift() ?? "").href);
  await guest.getByText("Email verified", { exact: true }).waitFor();
  await guest.getByLabel("Email", { exact: true }).fill(friend);
  await guest.getByLabel("Password", { exact: true }).fill(friendPassword);
  await button("Sign in").click();
  await guest.waitForURL((url) => url.pathname === "/invite");
  await shot("invite-accept", "desktop", guest);
  await button("Accept the license").click();
  await title("Rofoundry is yours.");
  await guest.getByRole("link", { name: "Go to your account", exact: true }).click();
  await guest.getByText(/^Lifetime license, granted on/).waitFor();
  await guest.getByRole("link", { name: "Download for Windows", exact: true }).waitFor();
  assert.equal(await guest.getByRole("link", { name: "Admin", exact: true }).count(), 0);

  // Both accounts load the page many times at once. Each sees only its own address and license.
  const mine = (await readSession()).cookie + "; load=mine";
  const theirs = (await readSession(guest)).cookie + "; load=theirs";
  const loads = Array.from({ length: 15 }, () => [
    { cookie: mine, own: email, other: friend, license: "purchased" },
    { cookie: theirs, own: friend, other: email, license: "granted" },
  ]).flat();
  await Promise.all(
    loads.map(async ({ cookie, own, other, license }) => {
      const html = await rendered("/account", cookie);
      assert(html.includes(own) && !html.includes(other), "Another account on the page");
      assert.equal(/Lifetime license, (\w+) on/.exec(html)?.[1], license);
    }),
  );
  assert.equal(readsWith(mine, purchasePath).length, 15);
  assert.equal(readsWith(theirs, purchasePath).length, 15);
}
await page.reload();
await page.getByRole("cell", { name: "Accepted", exact: true }).waitFor();
await page.setViewportSize({ width: 1280, height: 900 });
await nav("Users");
await heading("Users");
await visible("2 accounts");
await page.getByRole("button", { name: "Granted", exact: true }).click();
await page.waitForURL((url) => url.searchParams.get("license") === "granted");
await page.getByRole("link", { name: "Builder", exact: true }).waitFor({ state: "detached" });
await page.getByRole("button", { name: "All", exact: true }).click();
await page.getByRole("link", { name: "Builder", exact: true }).waitFor();
await shot("admin-users", "desktop");
await page.getByRole("link", { name: "Friend", exact: true }).click();
await heading("Friend");
await input("Add a note about this account").fill("Invited after the game jam.");
await click("Add note");
await page.getByRole("listitem").filter({ hasText: "Invited after the game jam." }).waitFor();
assert.equal(await input("Add a note about this account").inputValue(), "");
await shot("admin-user", "desktop");
// The admin signs in as the account through Better Auth's admin plugin and comes back.
await click("Sign in as this account");
await page.waitForURL(site + "/account");
await visible("Friend");
await visible(`Signed in as ${friend}`);
await shot("impersonating", "desktop");
await click("Back to admin");
await page.waitForURL((url) => url.pathname.startsWith("/admin/users/"));
await heading("Friend");
assert.equal(await page.getByText(`Signed in as ${friend}`).count(), 0);
await page.getByText("Admin session", { exact: true }).waitFor({ state: "detached" });
// A ban needs a second click and keeps its reason.
await click("Ban");
await input("Reason").fill("Shared the account");
await click("Ban account");
await visible("Reason: Shared the account");
await shot("admin-user-banned", "desktop");
await click("Unban");
await page.getByText("Reason: Shared the account").waitFor({ state: "detached" });
await nav("Sales");
await heading("Sales");
await visible("€119.99");
await shot("admin-sales", "desktop");
await nav("Overview");
await heading("Overview");
await page.getByText(/^1 purchased · 1 granted/).waitFor();
await shot("admin-overview", "desktop");
// A page read in the last 30 seconds opens from the cache, without a server function call.
{
  const calls: string[] = [];
  const record = (request: { url: () => string }) => {
    if (new URL(request.url()).pathname.startsWith("/_serverFn/")) calls.push(request.url());
  };
  page.on("request", record);
  await nav("Sales");
  await heading("Sales");
  await visible("€119.99");
  page.off("request", record);
  assert.deepEqual(calls, [], "Sales read the server again within 30 seconds");
}
// A filter keeps the list on screen, dimmed, until the filtered one comes. A page that is not
// cached shows grey blocks until its data comes.
{
  const slow = "**/_serverFn/**";
  await nav("Invitations");
  await heading("Invitations");
  await page.getByRole("cell", { name: "Accepted", exact: true }).waitFor();
  let answer = Promise.withResolvers<void>();
  await page.route(slow, async (route) => {
    await answer.promise;
    await route.continue();
  });
  await click("Revoked");
  await page.locator('[aria-busy="true"]', { hasText: friend }).waitFor();
  answer.resolve();
  await visible("No invitations.");
  await nav("Users");
  await heading("Users");
  await page.getByRole("link", { name: "Builder", exact: true }).waitFor();
  answer = Promise.withResolvers<void>();
  await link("Builder");
  const loading = page.locator('[role="status"]', { hasText: "Loading…" });
  await loading.waitFor();
  assert(await page.locator('[data-slot="skeleton"]').count(), "No grey blocks while loading");
  await shot("admin-pending", "desktop");
  answer.resolve();
  await loading.waitFor({ state: "detached" });
  await heading("Builder");
  await page.unroute(slow);
}
await page.setViewportSize({ width: 360, height: 800 });
await nav("Overview");
await heading("Overview");
await shot("admin-overview");

assert.deepEqual(errors, []);
assert.deepEqual(apiRequests, [], "The browser must reach the API only through the site");
console.log(
  "Auth smoke passed. Server-rendered session, redirects, no token in pages, account, purchase, password change and reset, device approval and sign-out, bearer /v1/me and denial, admin invitation and acceptance.",
);
