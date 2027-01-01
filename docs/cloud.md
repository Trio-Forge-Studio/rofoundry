# Cloud backend and paid features

This document records the decisions of 13, 14 and 18 December 2026, what is built, a sketch of the rest of the backend, and feature ideas to return to. Each section says which of the four it is. Only [Built](#built) exists in code. Production runs it, and [Deploying the cloud Worker and the website](cloud-deploy.md) says what has been proven.

The local hub stays the product. The cloud holds the account, what the account bought, and the features that need a server.

## Decided

- **Price.** The hub is a one-time lifetime purchase. Features that cost money every month are paid addons.
- **Access.** The hub has no free tier. It requires sign-in and a paid license before it does anything.
- **Addon scope.** Some addons are sold per account and some per game. The split per addon is not decided.
- **Order.** The hub comes first. No addon is scheduled until the hub works end to end.
- **Platform.** One Cloudflare Worker, deployed with [Alchemy](https://alchemy.run). TypeScript, D1, Drizzle ORM, Better Auth and Stripe.
- **Tax.** Stripe Managed Payments is the merchant of record. Stripe collects and remits sales tax and VAT for a 3.5% fee on top of the processing fee.
- **Sign-in.** The desktop and a headless host both use the OAuth device authorization flow. `apps/server` asks for a code, opens the browser and polls for a session token. The preload stays as it is.
- **Sign-in method.** Email and password. Cloudflare Email Sending sends the verification and password reset emails. No Google.
- **License.** The account owns the license, and there are no license keys. A license token lasts 7 days and a license covers three machines.

## Built

The API Worker in `apps/cloud` runs locally and in production. The website in `apps/web` serves the account pages. It is a Worker that reads the session and renders each page on the server, and it forwards the API routes that the pages call. [The website](cloud-deploy.md#the-website) says how it deploys.

The website speaks English and French, like the desktop app. English pages have no prefix and French pages start with `/fr-FR`, as in `/fr-FR/terms-of-service`. On a first visit the Worker picks the language from `Accept-Language` and saves it in a `locale` cookie for a year. After that the cookie decides, and the language switcher changes it. A `/fr-FR` address always renders French. The text lives in `apps/web/src/i18n`, one file per area and language. The emails the API Worker sends are still English only.

| Site route         | What it does                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `/sign-up`         | Creates an account and sends a verification email                                                                    |
| `/sign-in`         | Signs in and returns to the requested site page or the account page                                                  |
| `/forgot-password` | Requests a reset link by email                                                                                       |
| `/reset-password`  | Sets a new password with the emailed token                                                                           |
| `/account`         | Shows the name, the email and the license. You can buy the license, edit the name, change the password and sign out. |
| `/device`          | Checks a desktop code and asks the signed-in user to approve or deny it                                              |
| `/invite`          | Leads an emailed license link to sign-up or sign-in, then accepts the license                                        |
| `/admin/*`         | The admin dashboard: overview, users with a page each, invitations and sales. Only for an admin                      |

| API route            | What it does                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `/api/auth/*`        | Better Auth. Email and password, the device authorization flow, and bearer sessions              |
| `GET /v1/config`     | Returns the public `turnstileSiteKey` for the site's account forms                               |
| `GET /v1/health`     | Returns `{ "status": "ok" }`                                                                     |
| `GET /v1/me`         | Returns the signed-in user. Needs `Authorization: Bearer <token>`                                |
| `POST /v1/telemetry` | Checks a batch of desktop spans and forwards it to Axiom. No sign-in required                    |
| `POST /v1/license`   | Returns a signed license token for the bearer's account. See [Desktop license](#desktop-license) |
| `/v1/invite`         | GET reads an invitation by its token. POST accepts it for the signed-in account                  |
| `/v1/admin/*`        | Serves the admin dashboard and its actions. Only for an admin, see [Admin](#admin)               |

`packages/contracts/src/cloud.ts` declares health and account routes as an Effect `HttpApi`. The Worker handles [desktop telemetry](#desktop-telemetry) directly in `fetch` so it can limit requests and count bytes before decoding JSON.

- **Schema.** Drizzle owns every table, including the Better Auth tables, in `apps/cloud/src/schema.ts`. Drizzle Kit writes the migrations to `apps/cloud/drizzle`. Run `vp exec drizzle-kit generate --name <name>` in `apps/cloud` after a schema change.
- **Turnstile.** Sign-up, password reset requests and verification resends require a fresh `x-captcha-response` token. Sign-in needs none. The site reads the public key from `GET /v1/config`. The Worker verifies each token with Cloudflare. Local runs use [Cloudflare's test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) and need access to `challenges.cloudflare.com`.
- **Rate limits.** Sign-in, sign-up, password change, reset requests, resets and verification resends each allow 10 requests a minute per `CF-Connecting-IP`, counted by a Cloudflare rate limit binding. A request over the limit gets a 429 with `Retry-After: 60`. The counters are approximate and kept per Cloudflare location. Better Auth's own limiter stays off: it counts in one isolate's memory.
- **Accounts.** A new account must open the emailed verification link before it can sign in. The device client id is `rofoundry-desktop`. The Worker rejects any other. Codes expire after 10 minutes.
- **Email.** `apps/cloud/src/email.ts` sends through the provider that `EMAIL_PROVIDER` names: `cloudflare` uses a `send_email` binding named `EMAIL`, and `resend` calls Resend's HTTP API with `RESEND_API_KEY`. A failed send fails the request with a 502. [Deploying the cloud Worker](cloud-deploy.md#email) says which stage uses which.
- **Configuration.** The Worker reads `BASE_URL`, `SITE_URL`, `BETTER_AUTH_SECRET`, `EMAIL_FROM` and `EMAIL_PROVIDER`. `apps/cloud/.env.example` lists them. Better Auth's base URL is `SITE_URL`, so email links open the site, which forwards them to the API. The API redirects to `SITE_URL` after verification or a password reset request. The site's pages call only their own host. The site's Worker forwards the API routes to the cloud Worker, so the session cookie belongs to the site's host and the API needs no CORS for the site. [The website](cloud-deploy.md#the-website) gives the routes and the origin. The forwarded request keeps the browser's `Origin`, which Better Auth and `/v1/purchase` check against `SITE_URL`. `www.rofoundry.com` answers with a 301 to `rofoundry.com`. The desktop calls the API directly with a bearer token.
- **Tracing.** The Worker exports one `rofoundry-cloud` span per request, except for 4xx responses on the telemetry route. A valid W3C `traceparent` links it to the caller. Spans record the HTTP method, route and status, and [why a telemetry upload failed](#desktop-telemetry). Auth routes share `/api/auth/*` and unknown paths use `/*` to keep tokens and identifiers out of traces. The Worker flushes through `waitUntil` after handling the request.
- **Trace configuration.** [Alchemy binds an Axiom dataset to production](cloud-deploy.md#axiom). The resource attribute `deployment.environment.name` is `production` on `prod` and `development` elsewhere. Local export is off by default. To enable it, set `AXIOM_TRACES_URL` to an OTLP HTTP traces endpoint, `AXIOM_TRACES_DATASET` to the dataset name and `AXIOM_INGEST_TOKEN` to its ingest token. Leave the URL unset to disable export.

To run it:

| Command                        | What it does                                                                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vp run @rofoundry/cloud#dev`  | Starts the Worker in the local Workers runtime on a free port, with an empty local D1. It sends no email and prints each email to the console                                                                                              |
| `vp run @rofoundry/cloud#test` | Runs the device flow against the real Worker code: sign-up, the verification link, the device code, approval and denial, the token, `/v1/me`, password reset, and the license token with its machine limit. It needs no Cloudflare account |
| `vp run smoke:auth`            | Builds the site against a temporary local Worker, serves it with `vite preview` on workerd, runs the account and device flows in Chromium, and saves screenshots in `.headless/auth/`                                                      |

Install Chromium with `vp exec playwright-core install chromium --only-shell` in `apps/web` before the first browser check. The local Worker defaults to `SITE_URL=http://127.0.0.1:5173`. To use it manually, set `API_ORIGIN` to the origin it prints when you start or build the site, and open the site on that loopback host.

### Desktop sign-in

**Settings → Account** signs the desktop in and out. A build that [requires a license](#desktop-license) also signs in from its first screen, and signing out locks it.

1. `apps/server` posts to `/api/auth/device/code` with the client id `rofoundry-desktop`. It opens the verification page in the default browser and returns the code and the page address to the renderer. A headless or smoke run opens no browser, and the page shows the address to open by hand.
2. The server polls `/api/auth/device/token` at the interval the Worker gave and adds 5 seconds on `slow_down`. A dropped connection is retried until the code expires. `access_denied` and `expired_token` end the attempt. Leaving the page or choosing **Cancel** stops the poll.
3. With the token, the server reads `GET /v1/me` and shows the name and email.
4. **Sign out** posts to `/api/auth/sign-out` with the bearer token, then forgets the token, even when the Worker cannot be reached.

The server never writes the token to disk. It asks desktop main over the private parent-child IPC, as it does for the image and audio API keys, and desktop main encrypts it with `safeStorage` under `cloud-session` in the data folder. Each cloud origin has its own slot, so a build pointed at a local Worker never sends its token to production. The Linux engine asks through the same channel, and Windows opens the browser for it. On start, a token that `/v1/me` refuses with 401 is removed.

The server reads the cloud origin from `ROFOUNDRY_CLOUD_URL` at build time, like telemetry. A build without it shows that it cannot sign in. To try sign-in locally, start the Worker with `vp run @rofoundry/cloud#dev`, then build with `ROFOUNDRY_CLOUD_URL` set to the origin it prints.

### Desktop license

A license is an `active` `entitlement` row for the product `lifetime`. The hub proves it by signing in.

- **Token.** `POST /v1/license` takes the desktop's bearer token and returns a compact JWS signed with Ed25519. Its claims are the user id, a SHA-256 digest of the session token, the account's active products and an expiry 7 days ahead. The digest ties the token to one desktop session. The Worker answers 401 without a valid bearer, 403 with a `purchaseUrl` when the account owns no license, and 503 when the stage has no signing key.
- **Machines.** A machine is a desktop session that asked for a license. The `environment` table holds one row per such session, and a license covers three. A fourth deletes the session that asked least recently, which signs that hub out. Signing out frees the place. Web sessions do not count.
- **Sessions.** Each token moves its desktop session's expiry 90 days ahead. Web sessions keep Better Auth's 7 days.
- **Check.** `apps/server` verifies the signature with the public key in the build, then the session digest, the product and the expiry. Desktop main encrypts the token under `cloud-license`, next to the session. The server asks the Worker again every day, and every minute while it is locked offline. It asks for nothing before the first client connects, because the launcher reads the server's first IPC message as its address.
- **Gate.** Every product RPC runs behind the `Licensed` middleware and fails with `LicenseRequired`. Only the account and license calls stay open. Without a license the renderer shows one of three screens instead of the workspace: sign in, no license on this account, or could not reach Rofoundry.
- **The Worker refuses.** A 401 or a 403 locks the hub at once and deletes the saved token. A refund, or a dispute that is open or lost, locks an online hub at its next daily check.
- **The Worker gives no answer.** The hub runs on the saved token until it expires. A refunded hub that stays offline runs up to 7 days.
- **Which builds ask.** A build asks only when it names both `ROFOUNDRY_CLOUD_URL` and `ROFOUNDRY_LICENSE_KEY`. A smoke run never asks, because it drives the window and quits. [Licenses](cloud-deploy.md#licenses) says how to turn the check on for releases.
- **License without payment.** An admin sends one from the site's `/admin` page. The Worker emails a link to `/invite?token=…` that lasts 14 days: an address with no account gets an invitation to create one, and an account gets a grant email. The page accepts only for a signed-in account with the invited email, then adds an `active` row whose id is the invitation's, with no Checkout, so a revoked license cannot come back from the same link. A new email to an address revokes its pending link, and the admin can revoke one too. The account page labels such a license Granted. `node scripts/grant.ts <email>` still writes the row directly, with no email. The Stripe webhook finds rows by the entitlement id in a payment, so it never changes these.
- **Admins.** Better Auth's admin plugin gives each account a `role`. An account whose role includes `admin` opens `/admin` and calls `/v1/admin`. Any other account gets 403 from the Worker and a 404 page from the site. `node scripts/admin.ts <email>` in `apps/cloud` makes the first admin, with the same environment as the grant script. An admin promotes others from the dashboard.

### Admin

The site's `/admin` dashboard reads D1 through `apps/cloud/src/admin.ts`. Every route needs a session whose role includes `admin`, and every POST the site's `Origin`.

Account actions go through Better Auth's admin plugin at `/api/auth/admin/*`, which the site forwards with the rest of `/api/auth`. `apps/cloud/src/roles.ts` narrows what the `admin` role may do to listing and reading accounts, banning, signing them out, signing in as them and setting roles. The plugin's endpoints that create or delete an account or set its password, email or phone refuse every role. A ban deletes the account's sessions and refuses its next sign-in, so its hubs lock at their next license check. Signing in as an account makes a session of one hour that names the admin, the site shows a bar to go back, and an admin cannot sign in as another admin.

| Route                                | What it does                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/admin/overview`             | Counts accounts, licenses, revenue per currency and machines, sign-ups for 30 UTC days, the newest accounts and sales |
| `GET /v1/admin/users`                | 25 accounts a page, newest first. `q` searches the email and the name, `license` filters                              |
| `GET /v1/admin/users/:id`            | The account, its licenses, live sessions, invitations and notes                                                       |
| `POST /v1/admin/users/:id/notes`     | Adds a note of up to 2000 characters. `POST /v1/admin/notes/:id/delete` removes one                                   |
| `POST /v1/admin/licenses/:id/revoke` | Revokes a granted license. A purchase ends with a refund in Stripe instead                                            |
| `GET`, `POST /v1/admin/invites`      | Lists the last 200 invitations, `state` filters. POST sends one, see License without payment                          |
| `POST /v1/admin/invites/:id/revoke`  | Revokes a pending invitation                                                                                          |
| `GET /v1/admin/sales`                | Paid and refunded Checkouts, 25 a page                                                                                |

The repository is public, so the check inside the hub is honor-level. It gates the released build. A person who builds from source can remove it. The addons run on the Worker, so their paywall is enforced.

To try it locally, start the Worker with `vp run @rofoundry/cloud#dev`. It prints its origin and its license key. Build with `ROFOUNDRY_CLOUD_URL` and `ROFOUNDRY_LICENSE_KEY` set to them.

### Desktop telemetry

`POST /v1/telemetry` takes a JSON [TelemetryBatch](../packages/contracts/src/telemetry.ts) with 1 to 512 spans from one desktop runtime. The route does not check the desktop sign-in, so anyone can submit a batch. Cloudflare's rate limit binding counts up to 30 requests per minute per `CF-Connecting-IP`. One local server sends at most 6 batches a minute outside a burst, and a batch over the limit is lost. Requests without that header share a counter.

The Worker builds OTLP JSON from the decoded fields and uses its own ingest token. One resource identifies `rofoundry-main`, `rofoundry-renderer` or `rofoundry-server`, the app version, instance ID, platform and release channel. The channel determines the desktop environment (`production` for stable and canary, `development` for dev). The Worker stage determines the destination dataset. Each span keeps its trace and parent IDs, name, kind, timing and outcome. A failure sets the OTLP error status.

The Worker gives Axiom four seconds to answer. After a 5xx, a timeout or a failed connection it waits 250 ms and tries once more, which fits in the 10 seconds the desktop waits. A timed-out upload may still have arrived, so its spans can appear twice. When an attempt fails, the request's own span gets `telemetry.forward.failures`, even if the retry succeeds. It lists each attempt's HTTP status, `timeout` or `network`, for example `timeout,503`.

| Response | Meaning                                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------- |
| 200      | Axiom accepted the upload, or the Worker validated and discarded it because `AXIOM_TRACES_URL` is unset. |
| 400      | Invalid JSON, a schema mismatch including unknown batch or span fields, or a `dev` batch on `prod`.      |
| 413      | The declared or streamed body exceeds 1 MiB (1,048,576 bytes).                                           |
| 429      | The client exceeded the limit. `Retry-After` asks it to wait 60 seconds.                                 |
| 502      | Axiom refused the upload, the connection failed or no response arrived in time.                          |

### Before launch

These are known and not done. [Deploying the cloud Worker](cloud-deploy.md) describes production and CI, and the commands that plan, deploy and check it.

- **Client IP.** The API reads the client's address only from `CF-Connecting-IP`, which Cloudflare sets and a caller cannot. Requests from the site's pages reach the API through the site's Worker, which sets `X-Real-IP` to its visitor's `CF-Connecting-IP`. In production both Workers are on the `rofoundry.com` zone, and Cloudflare's [HTTP headers reference](https://developers.cloudflare.com/fundamentals/reference/http-headers/) says that a same-zone subrequest then carries that `X-Real-IP` as `CF-Connecting-IP`. No deploy has confirmed it yet.
- **Concurrent approve and deny.** Better Auth 1.7.30 lets both succeed, and the last write wins. The page disables its buttons during a request. The fix belongs upstream.
- **Sending domain.** Onboard `rofoundry.com` for Email Sending in the production account and set `EMAIL_FROM` to an address on it.

## The Worker (sketch)

t3code's relay is the reference. Its sources are at `infra/relay` in [pingdotgg/t3code](https://github.com/pingdotgg/t3code). Three of its choices carry over.

- **One Worker, one contract.** `/api/auth/*` goes to Better Auth. The hub and Worker share the `/v1` schemas in `packages/contracts`.
- **The Worker is a control plane.** It links machines, issues credentials and stores records. Traffic between a client and a host goes direct. A lifetime buyer must not cost bandwidth for as long as they use the hub.
- **Stages.** Only `prod` deploys, from `main`. Each developer has a personal `dev_` stage that runs locally. Staging and pull request previews were removed on 20 December 2026. Bring a staging stage back when two people work on the Worker at once.

t3code uses Clerk and PlanetScale Postgres. Rofoundry uses Better Auth and D1, so the Worker needs no connection pool.

The Worker does need a region. Both D1 databases are in California, and a signed-in route makes 2 to 5 database trips one after another. `placement: { region: "aws:us-west-1" }` in `alchemy.run.ts` runs the Worker near them, so a request crosses the distance once. Routes that make no database trip, such as `/v1/health` and `/v1/config`, get slower for callers far from California. Cloudflare's [Smart Placement](https://developers.cloudflare.com/workers/configuration/placement/) is not used, because it needs steady traffic from several locations. If a database moves, change the region with it.

Alchemy declares the Worker and the D1 database, and applies the Drizzle migrations at deploy. Two of its packages are left out on purpose.

- `@alchemy.run/better-auth` creates the Better Auth tables itself. That would give the database a second schema owner next to Drizzle.
- `@alchemy.run/drizzle` requires Drizzle ORM 1.0.0-rc.5 exactly. The repository pins rc.6.

`@alchemy.run/stripe` declares the product, the price and the webhook endpoint. `Stripe.consumeEvents` is not used, because it needs Alchemy's Effect Worker class, and this Worker is a plain module. [Payments](cloud-deploy.md#payments) lists what the stack declares.

### Data

Better Auth owns users, sessions, device codes, organisations, members and invitations. The Worker owns these tables.

| Table         | Holds                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entitlement` | One row per Checkout. User, product key (`lifetime`), status (`pending`, `active` or `revoked`), Checkout session id, payment intent id. Addons will add an organisation owner, a period end and a game. |
| `stripeEvent` | Processed event ids. A redelivered webhook changes nothing.                                                                                                                                              |
| `game`        | Owner, unique slug, Roblox universe id. The local project stores the id of its cloud game.                                                                                                               |
| `environment` | One row per desktop session that asked for a license: owner, created and last seen. Remote hosts will add a public key, a label and a revoked time.                                                      |

`game` is the record that the wiki, the Discord link and analytics all attach to. Create it before any of the three.

### Payment

The lifetime license costs €119.99, VAT included, and the website shows that one price. Stripe Managed Payments is the merchant of record. Adaptive Pricing converts the euro price for buyers in other currencies, who pay its conversion fee, so each sale settles in euros.

1. The account page calls `POST /v1/purchase` on the site with the session cookie, and the site forwards it. The Worker refuses another origin and a buyer who already owns the license.
2. The Worker writes a `pending` entitlement, then creates a hosted Checkout session in `payment` mode with `managed_payments` on. The entitlement id is the idempotency key, and it goes in the metadata of both the session and its payment intent.
3. The site sends the buyer to Checkout. Stripe returns them to `/account?purchase=complete`, which polls `GET /v1/purchase` until the license shows.
4. Each webhook event leads to its payment intent. The Worker reads that payment intent, its charge and its disputes from Stripe, and derives the status. It is `active` once paid, and `revoked` after a full refund or a dispute that is open or lost. A won dispute makes it `active` again.

Reading the current state on every event means order does not matter. In a sandbox test, `charge.dispute.created` arrived before `checkout.session.completed`. A Stripe error answers 500, and Stripe delivers the event again. D1 has no interactive transactions, so the handler writes the event id and the entitlement in one batch.

Better Auth's Stripe plugin documents subscriptions only. Do not use it for the lifetime purchase. It supports subscriptions owned by an organisation with a seat count, which may fit the addons.

## Reference catalog and community contributions

Only production provisions the catalog database, private contributions bucket, asset rate limits and scheduled importer. Personal deployments return 404 for asset routes. The local test harness uses isolated Miniflare bindings to exercise those routes without a Cloudflare subscription.

A separate production Worker runs every five minutes with access to the catalog D1 database and the private R2 bucket. It discovers one page of VFX and samples up to 100 thumbnail links for one genre. Each source has its own checkpoint. After a pass finishes, discovery pauses for a week while downloads continue. The Worker respects HTTP retry dates across runs.

Each run checks up to three effects and downloads up to two thumbnails. The Worker accepts only PNG files and verifies each VFX flipbook against [Intelfy's published SHA-256 digest](https://github.com/Intelfy-Co/virality-skills/blob/main/skills/intelfy-vfx/references/api.md). It ignores native Roblox model links and checks effects without flipbooks again in a week.

The importer approves verified thumbnails and flipbooks on insert. Community searches and downloads exclude RBXM files, including those from previous imports. Rediscovery preserves moderation decisions. Only the review collection exposes the original file URL. The desktop and agents use the same search and ranking for all approved items.

The private R2 bucket groups files by type. Thumbnails use `thumbnails/` and flipbooks use `vfx/flipbooks/`. Their filenames include the title, a SHA-256 digest and the extension. D1 stores the object key so renaming an item or changing its approval status leaves the file in place.

From `apps/cloud`, run `vp exec node local.ts --seed-only` for one live batch into local Miniflare storage. Leave at least a minute between batches. Run `vp exec node local.ts --community` to serve that same storage without fetching again. Both commands use the ignored `.rofoundry/community-cloud` directory. Standard tests use separate, disposable storage.

The API Worker requires a desktop bearer session and an active license for all [community and reference operations](community.md).

- `GET /v1/assets/references?kind=vfx&q=ice` returns up to 24 matches from the local index. The supported kinds are `thumbnail` and `vfx`. The server's `reference_search` MCP tool forwards only the category and query.
- `POST /v1/assets/contributions` checks the declared kind, MIME type, length and SHA-256. It stores files up to 32 MiB under `icons/`, `images/`, `models/` or `sounds/`. D1 records one submission per account and digest. Creator uploads still require review. Resubmitting a file preserves its review status.
- `POST /v1/assets/community/browse` returns up to 12 items per page. Community and favorites include approved items only. Owners see their submissions in My contributions. Administrators can review pending and reported items.
- `POST /v1/assets/community/action` records favorites, reports and withdrawals. Only an administrator other than the contributor can approve or reject an item. Approval sets the searchable name and tags.
- `GET /v1/assets/community/<id>` returns file bytes and metadata for authorized previews. Owners may preview their submissions and administrators may preview pending files. Adding `?intent=import` requires approval for everyone. Popularity counts distinct accounts requesting imports, including transfers that fail locally. Previews do not count.

Run `vp test run license.test.ts` in `apps/cloud` to exercise the catalog with fixtures in Miniflare.

## Remote features (sketch)

### Multi-machine environments

A host is a machine that runs the Rofoundry server. A client on another machine drives it. Follow t3code:

1. The host links to the account with the device flow and registers a public key.
2. The Worker allocates a tunnel hostname for the host.
3. A client asks the Worker for a one-time credential bound to the client's key, then connects to the host direct.

The Worker never holds a host session token. Most of the work is local. Today the server binds `127.0.0.1` and trusts one credential passed over IPC. Remote access needs sessions and scopes on the host first.

Studio runs only on a Windows or Mac host. A VPS host runs agents and the compiler.

### Remote schedules

A schedule lives on the host that runs it. The cloud lets the desktop manage a schedule on another host through the environment link. The Worker runs no agent and holds no model credential.

A webhook trigger needs a stable URL. The Worker forwards it to the host. t3code holds webhooks in a Durable Object per link while the host is offline.

### Organisations and shared asset banks

Better Auth's organization plugin provides organisations, roles, invitations and a member limit.

An asset bank is R2 objects plus D1 rows. The local asset library already records a digest per file, so sync is a push and pull by digest. The hub uploads straight to R2 with a signed URL. The Worker does not proxy the bytes. Each organisation has a storage quota.

R2 storage bills every month. An asset bank is an addon, not part of the lifetime price.

## Addon ideas

These are ideas, not designs. Each one attaches to a cloud `game`.

### Game wiki

A wiki matters through the life of a Roblox game. The hub can build one from the game's own data, so it stays accurate.

- **Build on the host.** An agent keeps an Astro project in the game repository. A generator script reads the game data, such as item tables, and writes the content. `astro build` runs on the host, so the build costs the cloud nothing.
- **Upload by digest.** The hub sends a manifest of paths and digests, then uploads only the files R2 does not have. A deployment is one manifest row. Publishing flips a pointer, and so does rollback.
- **Serve static files only.** A wildcard route maps `<slug>.<wiki-domain>` to the game's active manifest and reads from R2. No user code runs on the Worker.
- **Use a separate domain.** A wiki is HTML that the user wrote. On a subdomain of the account domain it could set cookies for the parent domain and phish under the Rofoundry name. Serve wikis from a domain used for nothing else.
- **Publish with the game.** Rebuild the wiki on **Promote to live**, behind the same human **Accept**.
- **Later.** Custom domains, and a wiki template in `packages/` with static search.

Public hosting needs reserved slugs, terms of use and a takedown path.

### Discord community bot

The user creates the server and invites the bot. The desktop scaffolds and manages the server.

- **One Discord application, owned by Rofoundry.** The desktop opens the install link. The redirect returns the guild id to the Worker with a signed state that names the account and the game.
- **A server plan in the game repository.** The plan declares channels, roles and permissions. An agent edits it, a human approves it, and the Worker applies the difference through the Discord REST API. Applying the same plan twice changes nothing.
- **Slash commands over the HTTP interactions endpoint.** That fits a Worker. Events such as a member joining need a gateway WebSocket that stays open. Leave them out at first.
- **Announcements.** Post release notes on **Promote to live** and link the wiki.
- **The bot token stays on the Worker.** It can act in every linked server. Every call checks that the account owns the link. Ask for the permissions the plan needs, never Administrator.

### Analytics

Custom analytics on the Rofoundry backend, close to real time, with a live dashboard in the desktop.

- **The game template ships the sender.** A server-side module batches events and posts them with `HttpService`. The ingest key is a Roblox secret. Client events go through the game server, so the key never reaches a player.
- **Typed events.** The hub owns the template, so the event schema can live with the game's types. An agent that adds a feature adds its events.
- **Ingest.** The Worker checks the key, then sends the batch to a Durable Object per game for live counters and to an append-only store for history.
- **Live dashboard.** The desktop holds a WebSocket to the game's Durable Object. The delay is the game's flush interval plus about a second.
- **Privacy.** Many players are children. Send no username, no chat and no free text. Use a per-game hashed player id. Check Roblox's terms for player data that leaves the platform.
- **Cost.** Every event costs money for as long as the game runs. Price by usage or by tier, with a hard cap per game and sampling above it.

## Pricing shape

The **Sold per** column is a suggestion. An addon that attaches to a `game` is sold per game. The others are sold per account or organisation.

| Product                    | Kind         | Sold per     | Why                                |
| -------------------------- | ------------ | ------------ | ---------------------------------- |
| Hub                        | One-time     | Account      | Runs on the buyer's machine        |
| Multi-machine environments | Undecided    | Account      | Costs one tunnel per host          |
| Asset bank                 | Subscription | Organisation | R2 storage                         |
| Wiki                       | Subscription | Game         | R2 storage and requests            |
| Discord bot                | Subscription | Game         | Worker requests                    |
| Analytics                  | Subscription | Game         | Cost grows with the game's players |

## Facts to check before building

These come from memory or from vendor documentation. None was run.

- The device flow from `apps/server`. The token works as a bearer in the Worker's own test.
- Workers KV cannot back Better Auth's secondary storage. Sessions stay in D1 at first.
- Discord requires verification before a bot joins 100 servers.
- `HttpService` allows 500 requests per minute per game server.
- A first-level wildcard certificate covers `<slug>.<wiki-domain>`.

## Open decisions

These wait until the hub works end to end.

- Which addons are sold per account and which per game? [Pricing shape](#pricing-shape) holds a suggestion.
- Do the addons share one subscription with several items, or does each addon have its own?
- Which addon comes first? The wiki is the cheapest to run. Analytics is the most expensive.
- Which store keeps analytics history?
