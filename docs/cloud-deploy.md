# Deploying the cloud Worker and the website

This document explains how the Worker in `apps/cloud` reaches Cloudflare, what checks a change before it reaches production, and how the pipeline avoids a deploy that would change nothing. [Cloud backend and paid features](cloud.md) describes the Worker itself. [The website](#the-website) covers the site in `apps/web`, which deploys to the same Cloudflare account and GitHub environment through its own workflow.

The code is written: the stack, the deploy script, the guard, the two workflows and the smoke test. Production was first deployed on 17 December 2026 (UTC) and serves `https://api.rofoundry.com`. It sends email through Cloudflare Email Sending. A staging stage and pull request previews ran in a second Cloudflare account until 20 December 2026, when they were removed. See [Decided](#decided). [Order of work](#order-of-work) says which steps are done. [What was measured](#what-was-measured) lists what held and what is still unproven.

## The shape

```mermaid
flowchart LR
  PR[Pull request] --> CI[ci.yml: check and test, no secrets]
  M[Run by hand on main] --> V[check and test]
  V --> PP[Plan production]
  PP -- no changes --> X[Stop. Nothing is uploaded, nobody is asked]
  PP -- changes --> PD[Deploy production, then check sign-in]
```

- A pull request runs the checks and gets no secret.
- A run on `main` runs the same checks, then plans production. A plan that finds no change deploys nothing. The workflow has no push trigger yet, so a maintainer starts every run by hand. Step 3 of [Order of work](#order-of-work) says when to add one.
- Nobody approves a production deploy. The checks are the gate: `vp run check`, the cloud tests, which run the sign-in and device flow on the deploy bundle in the local Workers runtime, and `vp run smoke:auth`, which drives the site against a local Worker.

## How the pipeline knows that nothing changed

Alchemy already knows. It stores, per stage, a SHA-256 of the Worker bundle, of the Worker settings and bindings, and of each migration file. On the next deploy it compares and does nothing when they match. It does not upload the Worker again and it sends no migration query. The source is `Workers/WorkerProvider.ts` and `D1/Database.ts` in `@alchemy.run/cloudflare` 2.0.0-beta.88.

The pipeline asks Alchemy the same question before it acts. `Alchemist.plan` builds the plan and `Alchemist.hasChanges` returns one boolean. The `alchemy` CLI uses that same predicate to decide whether to ask for confirmation. The CLI has no exit code for "no changes", so `apps/cloud/scripts/deploy.ts` calls the two functions and writes `changed=true` or `changed=false` for the workflow.

Every question of the form "is this stage behind?" has this one answer. The design keeps no record of its own.

| Option                                                     | Why not                                                                                                                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `on.push.paths` filters                                    | They miss a deploy that failed and never landed. The next merge that touches other files would skip the Worker, and the stage would stay behind.                                                 |
| A hash of the deploy inputs, compared with a stored marker | It is a second record of what is deployed, next to Alchemy's state. Two records can disagree.                                                                                                    |
| Plan each stage on every merge to `main`                   | **Chosen.** It is exact, and a stage that fell behind for any reason shows up as "changes" on the next run. It costs one install and one bundle build per merge, a few minutes on a free runner. |

Three consequences follow from using Alchemy's own hash.

- **Do not bind the commit SHA into the Worker.** A binding that changes on every commit changes the settings hash, and every merge would deploy. GitHub's deployment record for the environment holds the commit instead.
- **A secret rotation deploys by itself.** The settings hash covers binding values. Change the secret in GitHub and run the workflow by hand. The plan reports a change.
- **The bundle must be deterministic.** It is. Two clean checkouts of one commit produced the same hash for all seven bundle files.

## Production

### One Cloudflare account

Production has its own Cloudflare account on Workers Paid, at $5 a month. Its Alchemy state store lives in that account, and `Cloudflare.state()` reads it. No other stage deploys to it, so no token outside the production environments can read its D1 database, which holds emails and password hashes.

A maintainer creates the store once. Alchemy refuses to create a missing store from CI. In `apps/cloud`, with `CI=true`, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` set for the account, run:

```sh
vp exec alchemy state bootstrap --backend cloudflare --no-input
```

| Production        |                                                                |
| ----------------- | -------------------------------------------------------------- |
| Alchemy stage     | `prod`                                                         |
| Hostname          | `api.rofoundry.com`, a custom domain                           |
| Worker placement  | Near `aws:us-west-1`, [next to D1](cloud.md#the-worker-sketch) |
| D1 restore window | 30 days                                                        |
| Axiom traces      | `rofoundry-traces-prod`, 30 days                               |
| Axiom monitors    | Three, with optional notifications                             |
| Email             | Cloudflare Email Sending                                       |
| Data              | Real accounts                                                  |

### Axiom

Alchemy creates one `otel:traces:v1` dataset for production and one token that can only ingest into that dataset. It binds the dataset's OTLP endpoint as `AXIOM_TRACES_URL`, its name as `AXIOM_TRACES_DATASET` and the token as the Worker secret `AXIOM_INGEST_TOKEN`. Personal stages create no Axiom resources.

The GitHub environments hold the management credentials. Alchemy needs to manage datasets and API tokens and grant ingest access to new datasets. Keep the management token out of the Worker.

Workers Logs samples 1% of requests. Invocation logs are off because they would record the full request URL, including verification and password reset tokens.

### Alerts

Production uses all three Axiom monitor slots. Its management token also needs permission to manage monitors. Set the same optional `AXIOM_NOTIFIER_ID` in both production environments. With no ID, alerts remain visible in Axiom so you can inspect them before enabling notifications.

Every minute, each monitor checks the last five minutes of server spans in `rofoundry-traces-prod`. The overlap allows for late spans. One failure triggers an alert even at low traffic. No traffic is normal, so these checks cannot detect a stopped exporter.

Axiom checks a monitor's query against the fields its dataset already holds, and a new dataset holds none. The first deploy with monitors therefore fails at apply with `invalid field`, after the Worker is live. Send one request to the Worker and deploy again. Production needed that second pass.

| Alert                   | What happened and where to look first                                                                                                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Worker errors           | A request outside the next two rows returned 500 or higher. One request may be the only report of a broken route. Group failing spans by `attributes.http.route` and check the latest deploy.                                                                                                                |
| Email sends failing     | A 502 on sign-up, verification resend or password reset can block one user. Check Cloudflare Email Sending for a rejected send.                                                                                                                                                                              |
| Telemetry route failing | A 500 or higher on `/v1/telemetry` means a batch was lost after any retry. Read `telemetry.forward.failures` on the failing span, then check Axiom ingest status. If the span has no such attribute, the Worker itself failed. Workers Logs has the same reasons for 1% of requests, for when Axiom is down. |

The three alerts cover separate failures, so one failure raises one alert. The APL and notification delivery have yet to be tested live.

### Hostnames

`SITE_URL` names the site that forwards the auth routes to `BASE_URL`, so the browser keeps the session cookie on the site's host. Production uses `https://rofoundry.com` and `https://api.rofoundry.com`, respectively. See [The website](#the-website).

The Worker names are explicit, not generated, so `BASE_URL` is known before the first deploy.

A deployed stage whose `BASE_URL` is an HTTPS host outside `workers.dev` gets that host as the Worker's custom domain. The zone must already be in the production account. Production's host is `api.rofoundry.com`. Release builds carry that address since `v0.4.1-canary.20261217.2`, so a different host would strand installed builds until they update.

### Email

`apps/cloud/src/email.ts` has one `sendEmail` function and one small function per provider. The environment variable `EMAIL_PROVIDER` picks the provider, and the stack refuses any other value. A failed send fails the request with a 502. A new provider is one function there and one branch in the stack.

| Provider     | Used on    | What the stack binds                                              |
| ------------ | ---------- | ----------------------------------------------------------------- |
| `cloudflare` | Production | A `send_email` binding named `EMAIL`. The Worker holds no API key |
| `resend`     | No stage   | The secret `RESEND_API_KEY`. The Worker calls Resend's HTTP API   |

- **Why Resend is still there.** Staging used it, because Cloudflare sends only from a domain onboarded in the same account and staging had no domain. No deployed stage uses it since 20 December 2026. The local test still covers it.
- **Production is on Workers Paid.** It may send to anyone. 3,000 emails a month are included, then $0.35 per 1,000.
- **A personal `dev_` stage sends nothing.** Alchemy's local runtime writes each message to a file.

### Payments

`STRIPE_API_KEY` decides whether a stage sells. With the secret set, the stack declares three Stripe objects in that key's account and binds their ids and the key to the Worker. Without it, the stack declares nothing, and the Worker answers that purchases are not open.

| Object                              | What the stack sets                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Stripe.Product("LifetimeProduct")` | Tax code `txcd_10202000`, downloadable software for personal use                                                              |
| `Stripe.Price("LifetimePrice")`     | `lifetimePrice` from `packages/contracts`: €119.99 and US$129.99, both VAT-inclusive                                          |
| `Stripe.WebhookEndpoint("Billing")` | `BASE_URL` + `/v1/stripe/webhook`, the events in `stripeEvents`, the SDK's API version. Its signing secret goes to the Worker |

- **Production uses the live account.** It has sold since 19 December 2026. No deployed stage uses the Rofoundry sandbox. Its key is the restricted key `rofoundry-cloud-prod`, in `production-plan` and `production`.
- **Changing an amount replaces the price.** Stripe cannot edit a price, so the deploy creates a new one and the Worker gets the new id.
- **Removing the key from a stage that sold does not clean up.** The deploy would need the key to delete the objects. Archive them in the Dashboard instead.
- **The Worker uses the same key.** Stripe has no API to create a restricted key, so make one in the Dashboard. It needs write access to Products, Prices, Webhook Endpoints and Checkout Sessions, and read access to Payment Intents, Charges and Refunds, and Payment Disputes.
- **A personal `dev_` stage sells nothing.** `billing.test.ts` and the site's `smoke:auth` cover purchases against a fake Stripe.

### Licenses

`LICENSE_SIGNING_KEY` decides whether a stage issues licenses. Without it the Worker answers 503 on `POST /v1/license`. `vp run @rofoundry/cloud#license-key` prints a new pair: `LICENSE_SIGNING_KEY` is the secret, and `ROFOUNDRY_LICENSE_KEY` is the public key that a hub build pins. Each stage has its own pair.

Releases require a license once the repository variable `ROFOUNDRY_LICENSE_KEY` holds production's public key. Canaries build by themselves and installed hubs update by themselves, so turn it on in this order:

1. Add `LICENSE_SIGNING_KEY` to `production-plan` and `production`, then deploy.
2. Give a license to every account that must keep working: `node scripts/grant.ts <email>` in `apps/cloud`, with `ALCHEMY_STAGE`, `CLOUDFLARE_ACCOUNT_ID` and a `CLOUDFLARE_API_TOKEN` that can write to D1. A grant gives a license without a payment, for example to the team.
3. Set the repository variable `ROFOUNDRY_LICENSE_KEY`. From the next release on, a hub runs only when signed in to an account that owns a license.

- **Production's pair is set.** Since 19 December 2026 the two production environments hold the signing key and the repository variable holds its public key. The first release built with this step requires a license. Set `PAUSE_CANARY=true` until production is deployed and the licenses are granted.
- **The grant ran on production on 19 December 2026**, through Cloudflare's D1 API. `scripts/admin.ts` shares its call, in `scripts/d1.ts`.
- **Changing the key locks installed builds.** A build pins one public key. After a change it refuses the new tokens, runs on its saved one for up to 7 days, then stays locked until it updates.
- **A `dev_` stage issues no license**, unless its environment sets the key. `license.test.ts` covers the route on a local Worker, which makes its own pair.

### Downloads

Production declares the R2 bucket `rofoundry-downloads-prod` with the custom domain `download.rofoundry.com`. It serves the Windows installers, the update feeds `win/latest.yml` and `win/canary.yml`, and the story renderer archive under `tools/`. Every release build carries that address, so updates keep working when the repository goes private. [Windows releases](spec.md#windows-releases) describes what the release workflow writes.

- **The bucket is retained.** Removing it from the stack leaves it and its files in place, because installed builds would stop updating. Delete it in the dashboard if that is ever intended.
- **R2 must be enabled in the production account.** Cloudflare asks for it once in the dashboard, even within the free tier.
- **The release workflow writes with its own key.** It uses the S3 API with an R2 token for this bucket only, held in the `downloads` environment. The deploy token cannot write objects to the bucket, and the release key cannot change the stack.
- **Old canaries are pruned.** After each release reads its files back, the workflow deletes the installers and blockmaps of every canary but the newest 20. It never deletes a stable installer. An install more than 20 canaries behind still updates, but downloads the whole installer, because the update needs its own version's blockmap to fetch only the changed blocks. No R2 lifecycle rule does this. An age rule would also delete the canary that `canary.yml` still names after a long pause. A failed prune leaves a warning on the run and does not fail the release.
- **What it costs.** R2 charges for storage, not for downloads. Twenty canaries and the stable installers are a few GB, under ten cents a month.

### What a stage may be

`alchemy.run.ts` reads the stage and fails for any name that is not `prod` or a personal `dev_` stage. That includes `staging` and `pr-<number>`, the stages that were removed. With no `--stage` flag Alchemy picks `live_<user>`, so the guard also stops an accidental deploy from a laptop.

A `dev_` stage never reaches Cloudflare. The deploy script runs it with Alchemy's local providers and keeps its state in memory.

The stage name is not a workflow argument. Each GitHub environment sets `ALCHEMY_STAGE` next to its own credentials, and the deploy script reads only that variable.

`alchemy destroy` skips the stack program, so the guard in `alchemy.run.ts` does not cover it. The deploy script has no destroy command.

## The workflows

| File               | Runs on                                                | Jobs                                                                                     | Secrets          |
| ------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ---------------- |
| `ci.yml`           | Every pull request, and called by `cloud-deploy.yml`   | Together: `check`, `cloud` (`vp run @rofoundry/cloud#test`) and `website` (`smoke:auth`) | None             |
| `cloud-deploy.yml` | By hand on `main` only. It has no push trigger yet     | `verify`, `production-plan`, `production`                                                | Two environments |
| `web-deploy.yml`   | Every push to `main` that touches the site, or by hand | `production`. See [The website](#the-website)                                            | `production`     |
| `release.yml`      | Every half hour, or by hand with `canary` or `stable`  | `prepare`, `verify` beside the Windows `build`, then `publish`. See [the spec](spec.md)  | `downloads`      |

`ci.yml` has no path filter. A filtered workflow that does not run leaves a required check pending forever. Instead, on a pull request, the `cloud` and `website` jobs compare the change with the files their suite reads and end early when it touches none of them. `cloud-deploy.yml` always runs both. It also rejects a pull request that edits or deletes a file under `apps/cloud/drizzle` that exists on `main`.

| Command in `apps/cloud`                  | What it does                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| `node scripts/deploy.ts plan`            | Plans the stage in `ALCHEMY_STAGE` and writes `changed` for the workflow          |
| `node scripts/deploy.ts apply [--force]` | Plans, then deploys when the plan has changes or `--force` is given               |
| `node scripts/guard.ts production`       | Applies the two guards below from GitHub's deployment records                     |
| `node scripts/smoke.ts`                  | Checks the deployed Worker at `BASE_URL`. [Checking a deploy](#checking-a-deploy) |

### GitHub environments

| Environment       | Holds                                                     |
| ----------------- | --------------------------------------------------------- |
| `production-plan` | The production account's token and the production secrets |
| `production`      | The same values as `production-plan`                      |

Both accept the `main` branch only. Neither has a required reviewer. The owner removed the last one, on `production`, on 17 December 2026. The release workflow uses a third, `downloads`, with the `main` branch only. It holds `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `ANTHROPIC_API_KEY`, all secrets. The last one writes the [release notes](spec.md#windows-releases). Create the R2 key in the production account under R2, Manage API tokens, with Object Read & Write on `rofoundry-downloads-prod` only.

| Name                    | Kind     | Where                                                                 |
| ----------------------- | -------- | --------------------------------------------------------------------- |
| `ALCHEMY_STAGE`         | Variable | Both. `prod`                                                          |
| `AXIOM_TOKEN`           | Secret   | Both. Axiom management token                                          |
| `AXIOM_ORG_ID`          | Secret   | Both when using a personal access token. Leave unset for an API token |
| `AXIOM_NOTIFIER_ID`     | Variable | Optional. The same Axiom notifier ID in both                          |
| `CLOUDFLARE_ACCOUNT_ID` | Secret   | Both                                                                  |
| `BASE_URL`              | Variable | Both. The origin, with no path                                        |
| `SITE_URL`              | Variable | Both. The site origin, with no path or trailing slash                 |
| `EMAIL_FROM`            | Variable | Both                                                                  |
| `EMAIL_PROVIDER`        | Variable | Both. `cloudflare`                                                    |
| `STRIPE_API_KEY`        | Secret   | Both. The restricted live key, see [Payments](#payments)              |
| `LICENSE_SIGNING_KEY`   | Secret   | Both. See [Licenses](#licenses)                                       |
| `CLOUDFLARE_API_TOKEN`  | Secret   | Both                                                                  |
| `BETTER_AUTH_SECRET`    | Secret   | Both                                                                  |
| `SMOKE_EMAIL`           | Secret   | `production`                                                          |
| `SMOKE_PASSWORD`        | Secret   | `production`                                                          |

GitHub prints every variable in the run log, and this repository's logs are public. The account ID and the smoke account's address are secrets for that reason, so GitHub masks them.

The plan needs the production secrets, because the settings hash covers them and the state store needs the token. So the production secrets are used on every run, and nothing hides them from code on `main`. [Decided](#decided) names the stricter alternative that was turned down.

### The production jobs

`production-plan` runs beside `verify`, because it only reads. It applies the two guards and plans. With no changes, the run ends. `production` waits for both.

`production` runs when that plan has changes, when the previous production attempt failed, or when a person started the workflow with `force`.

1. Take the `cloud-production` concurrency group.
2. Log the time, so a D1 restore has a point to return to.
3. Plan again and deploy the commit of this run.
4. Run the smoke check.

A run waiting for the group runs after the deploy in progress. The guard stops it when a newer commit has an attempt.

### Two guards on every deploy

- **No older commit.** Read the deployment attempts for `production` from GitHub, from the newest back to the last success, whatever their status. Stop when this run's commit is not the commit of each attempt or a descendant of it. The last success alone is the wrong reference: a deploy can go live and then fail its checks, and an older queued run would pass.
- **A failure halts the stage.** When an attempt since the last success failed, the first attempt of a run triggered by a push changes nothing and fails with a message. A person inspects, then re-runs the job or starts the workflow by hand. A half-applied migration must not be sent again by the next unrelated merge.

The guard treats a status it does not know as a failure. Both production jobs guard the `production` environment.

### Safety in a public repository

- A pull request from a fork gets a read-only token and no secret. No workflow uses `pull_request_target`.
- Deploy secrets live only in the environments.
- Every workflow pins each action to a commit SHA. `ci.yml`, `cloud-deploy.yml` and `web-deploy.yml` set `permissions: contents: read`, and the cloud deploy jobs add `deployments: read` for the guard. `release.yml` grants `contents: read` to the jobs that pick the version, run the checks and build the installer, `contents: write` to its publish job, and to its stable bump job to commit the next version to `main`.
- The Cloudflare tokens carry an expiry date. Cloudflare has no short-lived OIDC exchange for GitHub Actions.

### Token permissions

The production Cloudflare API token needs **Turnstile Sites Write**. Alchemy creates a managed widget for the hostname in `SITE_URL`. It binds `TURNSTILE_SECRET_KEY` as a Worker secret and `TURNSTILE_SITE_KEY` as a plain variable.

The token needs Workers Admin, D1 Write and Secrets Store Write. It also needs Zone Read and Workers Routes Write on the zone of the custom domain, and Workers R2 Storage Write for the downloads bucket and its domain. Nobody has deployed the bucket with these permissions yet. Secrets Store Write is needed on every run, because Alchemy reads its state credential through a Secrets Store binding.

Create the token in the production account, under Account settings, Access management, Account API tokens. An account token belongs to the account and cannot reach another one.

Workers Admin is the new name of Workers Scripts Write, which Cloudflare is replacing. Workers Editor is not enough, because it cannot create a Worker, and the first deploy creates two. The dashboard shows Write as Edit.

These names come from the permission catalog in Alchemy's source and from Cloudflare's [Workers roles](https://developers.cloudflare.com/workers/authorization/workers/) page. On 15 December 2026 account tokens with these three permissions created both state stores and planned the `staging` stage. Nobody has tested a deploy with them, or a smaller set.

## The website

The site in `apps/web` is a Worker that renders each page on the server and serves `apps/web/dist/client` as static assets. It forwards `/api/auth/*`, `/v1/purchase`, `/v1/config`, `/v1/invite` and `/v1/admin/*` to the cloud Worker at its `API_ORIGIN` variable, so the session cookie belongs to the site's host. `apps/web/wrangler.jsonc` declares the Worker and its `API_ORIGIN`. The Cloudflare Vite plugin bakes the configuration into the build and records it in `apps/web/.wrangler/deploy/config.json`. Set `API_ORIGIN` to point a build at another cloud Worker. `wrangler deploy` then publishes that build. The site uses no Alchemy state, no plan and no guard, so every run builds and publishes.

The server reads the visitor's session from the cloud Worker before it renders, so the navbar and each page match it, and the account pages redirect before they render. No route is prerendered. The desktop does not use the site's forwarding: it calls `api.rofoundry.com` with a bearer token.

The site forwards to `api.rofoundry.com`, a custom domain in the same zone, which Cloudflare allows. The same-zone fetch passes the visitor's address to the API. A site pointed at a cloud Worker on workers.dev would need the compatibility flag `global_fetch_strictly_public`, or Cloudflare answers with error 1042. [Client IP](cloud.md#before-launch) says how.

The Worker is `rofoundry-web`, served at `https://rofoundry.com` and `https://www.rofoundry.com`, both custom domains.

The server answers a request on `www.rofoundry.com` with a 301 to `rofoundry.com`.

**Deploy website** (`web-deploy.yml`) runs on every push to `main` that changes a file the site build reads: `apps/web`, the desktop renderer files it imports, the lockfile and the root configuration. Run it by hand from `main` for a change those paths miss.

The `production` job builds the site and smoke-tests the build, served by `vite preview` on workerd. It then publishes to `rofoundry.com`, checks that `/` and `/sign-in` load only scripts from this build, and checks that `www.rofoundry.com` answers a 301 to the same path on `rofoundry.com`.

The job holds its own concurrency group, so a newer merge replaces an older run still waiting for its turn. A run never cancels a deploy in progress.

The server-rendered site must reach production before the cloud Worker that goes with it: that Worker has no CORS and emails links under the site's `/api/auth/*`, which the old static site cannot serve, while the new site works with the old Worker. The site deploys on merge and the cloud Worker by hand, so run Deploy cloud after Deploy website has finished. Sessions on `api.rofoundry.com` do not carry over to `rofoundry.com`, so signed-in users sign in once more.

The job uses the `production` [GitHub environment](#github-environments) and reads `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` from it. It uses `deployment: false`, so the site never adds a record to the deployment history that the cloud guards read.

## Checking a deploy

Two checks cover a deploy. They share their steps in `apps/cloud/flow.ts`.

- **The local test** is `apps/cloud/device.test.ts`. It runs the whole sign-in flow against the Worker in the local Workers runtime: sign up, open the verification link, request a device code, approve it, poll for the token, call `/v1/me`, and reset the password. It runs once per provider. A stand-in for the `EMAIL` binding or for Resend's API hands each message to the test. The Worker it loads is the bundle that Alchemy's deploy bundler writes, with the migrations applied by Alchemy's own runner.
- **The smoke check** is `scripts/smoke.ts`. It runs against the deployed production Worker.

The smoke check has four parts.

- **Probes.** `GET /v1/health` and a 401 from `/v1/me` with no token.
- **A sign-in.** The check signs in as the smoke account and calls `/v1/me`. The probes alone pass while every signed-in user gets a 401, which a reviewer showed with a schema the Worker could not read.
- **A device pairing.** The check verifies the device link points to `SITE_URL/device`. The smoke account approves the code. The check polls for the token, calls `/v1/me` with it, and signs that session out.
- **Turnstile.** The check requests a password reset without a token and expects HTTP 400 with `MISSING_RESPONSE`. It sends no email. Use the site to check delivery with a real challenge.

The smoke account is one account that a maintainer creates once, by hand, on the site at `/sign-up`. The first deploy of a new stage fails its smoke check, because the smoke account does not exist yet. Create it, set `SMOKE_EMAIL` and `SMOKE_PASSWORD`, and re-run the job.

The smoke check does not read mail. No deploy proves that a sign-up sends a verification link that points at `SITE_URL`. The local test proves it for the same bundle, and creating the smoke account proved it once.

The Worker gets no test-only route.

## Changing the database

Old desktop installs keep calling the Worker for months. Alchemy applies a migration before it switches the Worker, so for a moment the old Worker runs on the new schema. Four rules follow.

1. **A deploy may only add.** A new table, a new nullable column, a new index, a new optional field in `/v1`. The previous Worker and every shipped desktop must keep working.
2. **A migration ships alone.** It goes in its own commit and reaches production before the code that needs it. A revert of the code then never touches a migration.
3. **A removal takes two production deploys.** First ship code that no longer reads or writes the column, and let it reach production. Drop the column in a later deploy. Never roll back past the first one.
4. **Never edit, delete or revert a migration that has been applied.** Alchemy compares the applied history with the files and refuses to deploy when one is missing or changed. The stage stays stuck until the file is back. To undo a migration, write a new one.

A migration that fails on D1 through Alchemy is not guaranteed to roll back, because Alchemy sends it as one multi-statement query, not as a transaction. The local D1 did roll back in a test. Remote D1 is untested. This is the case the halt guard exists for.

## Going back

| Problem                                | Way back                                                                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bad code                               | Revert the code commit on `main` and run Deploy cloud by hand. It deploys the revert to production. In an emergency, roll back to the previous Worker version in the Cloudflare dashboard first, then revert. |
| Bad migration                          | Write a new migration that repairs it. Never revert the commit.                                                                                                                                               |
| Damaged data                           | Restore D1 to a point in time. The restore works in place and discards every write after that point, so freeze sign-ups first.                                                                                |
| A change made by hand in the dashboard | Alchemy does not see it. Run the workflow by hand with `force` to put the declared state back.                                                                                                                |

A Worker rollback restores code, bindings and secrets. It does not undo a migration. Rules 1 and 2 are what keep a rollback possible.

## What was measured

Two reviewers ran these against the code at commit `b2741a2`, with Alchemy's local providers. Nothing touched Cloudflare.

| Claim                                                                        | Result                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two clean builds of one commit give the same bundle                          | Held. Identical hashes for all seven files, from two clean clones                                                                                                                                                       |
| A stack can refuse an unknown stage and set an explicit Worker name          | Held                                                                                                                                                                                                                    |
| An unchanged D1 plans as no change, and an added migration plans as a change | Held                                                                                                                                                                                                                    |
| Alchemy applies migrations before it switches the Worker                     | Held. A failing migration left the Worker untouched                                                                                                                                                                     |
| Reverting a commit that added a migration                                    | Fails. Alchemy printed "Applied migration history does not match the local files"                                                                                                                                       |
| The Worker starts under `alchemy dev`                                        | Failed, now fixed. The compatibility date `2026-12-08` was newer than the runtime Alchemy 2.0.0-beta.88 ships, which stops at `2026-11-24`. The date is now `2026-11-24`. Alchemy reported the failed deploy as applied |
| An unchanged Worker plans as no change, locally                              | Cannot be shown. Alchemy's local Worker provider plans an update in every new process                                                                                                                                   |

Two runs of `cloud-deploy.yml` against the staging account on 16 December 2026 settled these. Both ran before the stack declared any Axiom resource, so the next run reports changes.

| Claim                                                                  | Result                                                                                                                                   |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| The token permissions are enough for a deploy                          | Held. The first run created the Worker and the database and applied the migration                                                        |
| The Cloudflare Worker provider plans no change for an unchanged Worker | Held. The second run was a later commit with the same Worker, and it printed `Cloud apply: no changes`                                   |
| The guard lets a hand-started run pass after a failed attempt          | Held. The first run failed its smoke check, and the second ran the smoke check for that reason                                           |
| Resend, with no verified domain, sends only to the account owner       | Held. It answered 403 for another address, with "You can only send testing emails to your own email address", and delivered to the owner |
| The smoke check passes against the deployed Worker                     | Held on staging, with the smoke account                                                                                                  |

Still unproven, because each needs a live account:

- That an unchanged Worker plans no change when the commit is also the same. The second run was a different commit.
- That Alchemy creates each Axiom dataset and ingest token, applies retention and configures Workers Logs. Query the stage's dataset for the smoke check's `rofoundry-cloud` spans, then repeat the plan at the same commit and check for no changes.
- Whether remote D1 rolls back a migration that fails halfway.
- That a Worker with a `send_email` binding deploys with the token permissions above.
- That Cloudflare accepts a send from the production Worker.
- The two production jobs. `production-plan` has only failed, for lack of configuration.

## Order of work

Each step ends in a check that can run.

1. **Prepare the stack.** Done. `Cloudflare.state()` for deployed stages, the stage guard, the explicit names, the deploy script, and a compatibility date that every local runtime supports.
2. **Test through the deploy bundle.** Done. The device-flow test loads the bundle from Alchemy's deploy bundler into the local Workers runtime, not through `alchemy dev`, which reports success even when the Worker did not start.
3. **Add the workflows.** Done. `ci.yml` runs on every pull request. `cloud-deploy.yml` runs only by hand for now. With a push trigger, every merge to `main` would fail at `production-plan` until production is configured. Add `push` on `main` to the workflow after step 7.
4. **Create staging.** Done. The first run deployed, and the second reported no changes.
5. **Run the smoke check on staging.** Done. It passes with the staging smoke account, and Resend delivers its email.
6. **Harden for production.** Done. [Rate limits](cloud.md#built) use a Cloudflare rate limit binding.
7. **Create production.** The paid account, its state store, the custom domain, the sending domain, the smoke account, and the two production environments. The first plan reported changes, so the first deploy went through the approval that production had then. Deployed on 17 December 2026 (UTC), without the smoke account. Until `SMOKE_EMAIL` and `SMOKE_PASSWORD` are set in `production`, its job fails at the smoke step after a successful apply.

8. **Pull request previews.** Built on 17 December 2026 in the staging account. Never used after the pull request that added them.
9. **Remove staging and previews.** Done in the repository on 20 December 2026. [Removing the staging account](#removing-the-staging-account) lists what is left to delete outside it.

## Decided

The owner decided these on 14 December 2026.

- **Two Cloudflare accounts.** One for staging and one for production. Replaced on 20 December 2026, below.
- **Production is planned on every merge.** The production credentials are used without an approval. The stricter alternative kept them behind the approval and decided "is production behind?" from two git tags that the pipeline moves. It was turned down because it adds a second record of what is deployed, with its own rules for a failed deploy, a rotated secret and the first deploy.

The owner decided this on 17 December 2026.

- **No approval before production.** A production deploy waited for one required reviewer, who was the owner, so it added a click and no second opinion. The cloud and the site then promoted when staging passed.

The owner decided this on 16 December 2026.

- **Email providers behind one interface.** Production sends through Cloudflare Email Sending on Workers Paid. Staging sent through Resend, because Cloudflare refuses a sender domain that another account owns and staging had no domain. The owner first chose Cloudflare on both stages the same day, then changed it for that reason.
- **The smoke check uses one existing account per stage.** The first staging smoke test signed up with a Resend test address and read the link back through Resend's API. Cloudflare has no such read. One check that works with every provider replaced it.

The owner decided this on 20 December 2026.

- **No staging, no previews.** A second deploy of every change slowed production down: the staging job had to pass first, and on 20 December an authentication error in that job stopped a production deploy. The checks in `verify` gate production instead. They run the sign-in and device flow on the deploy bundle, the site against a local Worker, and Alchemy's own migration runner. The guards, the production smoke check, the migration rules, Worker rollback and the D1 restore window stay. What is no longer tested before production: a real Cloudflare deploy with the new token permissions or bindings, the Stripe sandbox, and the Workers Free CPU limit. Bring back a staging stage when a second person works on the Worker, or before a risky migration.

## Removing the staging account

The repository no longer deploys to the staging account. No desktop build talks to it: every release takes `ROFOUNDRY_CLOUD_URL` from the repository variable, which names `https://api.rofoundry.com`. Delete these by hand once the change is on `main`:

1. The GitHub environments `staging` and `preview`, with their secrets.
2. In the staging Cloudflare account: the Workers `rofoundry-cloud-staging`, `rofoundry-web-staging` and `alchemy-state-store`, the D1 database `rofoundry-auth-staging`, the Turnstile widget `rofoundry-accounts-staging-…` and the secrets store that holds the state store's credential. R2 was never enabled there. Revoke the account's API tokens.
3. In Axiom: the dataset `rofoundry-traces-staging`, the ingest token `rofoundry-trace-ingest-staging` and the staging management token.
4. In the Stripe sandbox: the webhook endpoint that points at the staging Worker.
5. The Resend API key used by staging.

## Open decisions

- **The production sender.** The owner bought `rofoundry.com` on 16 December 2026. The sender address is proposed, not decided.
- **Checks on the rest of the repository.** `ci.yml` checks the whole repository for format, lint and types, and tests the cloud package only. The desktop and server tests run only at release today, on Linux, and the tests that need Windows run on Windows.
