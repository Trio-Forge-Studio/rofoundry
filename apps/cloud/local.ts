import assert from "node:assert/strict";
import { once } from "node:events";
import { cp, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import {
  licenseKeyPair,
  authRateLimit,
  assetRateLimit,
  previewRateLimit,
  telemetryRateLimit,
  testTurnstile,
} from "./runtime.ts";
import { Schema } from "effect";
import {
  fetch as outboundFetch,
  Miniflare,
  type MiniflareOptions,
  type Request,
  Response,
} from "miniflare";
import type { TraceEnv } from "./src/observability.ts";

const Mail = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  subject: Schema.String,
  text: Schema.String,
  html: Schema.String,
});

// Stands in for the send_email binding and hands each message to Node.
const mailbox = `import { WorkerEntrypoint } from "cloudflare:workers";
export class Mailbox extends WorkerEntrypoint {
  async send(message) {
    const response = await fetch("http://mailbox", { method: "POST", body: JSON.stringify(message) });
    if (!response.ok) throw new Error("Local email delivery failed");
    return { messageId: crypto.randomUUID() };
  }
}
export default { fetch: () => new Response(null, { status: 404 }) };`;

export async function localPort() {
  await using socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  if (!address || typeof address === "string") throw new Error("Missing local port");
  return address.port;
}

export const localSite = "http://127.0.0.1:5173";

// Stands in for api.stripe.com, so a test can sell without a Stripe account.
export interface LocalStripe {
  api: (request: Request) => Response | Promise<Response>;
  webhookSecret: string;
  priceId: string;
}

export const BuiltWorker = Schema.Struct({
  date: Schema.String,
  flags: Schema.Array(Schema.String),
  mainModule: Schema.String,
  modules: Schema.Record(
    Schema.String,
    Schema.Struct({ type: Schema.Literal("esm"), contents: Schema.String }),
  ),
});

// Bundling the Worker and migrating its databases takes longer than most tests, and importing
// Alchemy for it does too. test-setup.ts does it once, and each test starts from a copy.
async function prepareWorker() {
  const directory = process.env.CLOUD_TEST_DIRECTORY;
  if (!directory) {
    const { bundleWorker, migrate } = await import("./build.ts");
    return { built: await bundleWorker(), state: undefined, migrate };
  }
  const state = join(directory, crypto.randomUUID());
  await cp(join(directory, "state"), state, { recursive: true });
  const built = JSON.parse(await readFile(join(directory, "worker.json"), "utf8"));
  return { built: Schema.decodeUnknownSync(BuiltWorker)(built), state, migrate: undefined };
}

export async function startLocal(
  secret: string,
  from: string,
  deliver: (mail: typeof Mail.Type) => void | Promise<void>,
  provider: "cloudflare" | "resend" = "cloudflare",
  traces: TraceEnv = {},
  site = localSite,
  stripe?: LocalStripe,
  resourcePersistencePath?: string,
  port = 0,
) {
  const key = crypto.randomUUID();
  // Each local Worker signs licenses with its own key. `licenseKey` is what a hub build pins.
  const license = await licenseKeyPair();
  const outboundService = {
    type: "fetcher" as const,
    handler: async (request: Request) => {
      if (request.url === "https://challenges.cloudflare.com/turnstile/v0/siteverify")
        return outboundFetch(request);
      if (stripe && new URL(request.url).hostname === "api.stripe.com") return stripe.api(request);
      try {
        if (provider === "resend") {
          assert.equal(request.url, "https://api.resend.com/emails");
          assert.equal(request.headers.get("authorization"), "Bearer " + key);
        }
        await deliver(Schema.decodeUnknownSync(Mail)(await request.json()));
        return new Response(null, { status: 204 });
      } catch {
        return new Response(null, { status: 502 });
      }
    },
  };
  const { built, state, migrate } = await prepareWorker();
  const { date, flags, mainModule, modules } = built;
  const persistence = resourcePersistencePath ?? state;
  const baseUrl = { type: "text" as const, value: site };
  const options = {
    ...(persistence && { resourcePersistencePath: persistence }),
    host: "127.0.0.1",
    port,
    workers: [
      {
        dev: provider === "resend" || stripe ? { outboundService } : {},
        config: {
          name: "cloud",
          compatibilityDate: date,
          compatibilityFlags: [...flags],
          manifest: {
            mainModule,
            modules,
          },
          env: {
            ...Object.fromEntries(
              Object.entries(traces).map(([name, value]) => [
                name,
                { type: "text" as const, value },
              ]),
            ),
            BETTER_AUTH_SECRET: { type: "text", value: secret },
            SITE_URL: { type: "text", value: site },
            TURNSTILE_SITE_KEY: { type: "text", value: testTurnstile.sitekey },
            TURNSTILE_SECRET_KEY: { type: "text", value: testTurnstile.secret },
            BASE_URL: baseUrl,
            EMAIL_FROM: { type: "text", value: from },
            EMAIL_PROVIDER: { type: "text", value: provider },
            LICENSE_SIGNING_KEY: { type: "text", value: license.signingKey },
            ...(provider === "resend"
              ? { RESEND_API_KEY: { type: "text" as const, value: key } }
              : {
                  EMAIL: { type: "worker" as const, worker: "mailbox", exportName: "Mailbox" },
                }),
            ...(stripe
              ? {
                  STRIPE_SECRET_KEY: { type: "text" as const, value: "sk_test_local" },
                  STRIPE_WEBHOOK_SECRET: { type: "text" as const, value: stripe.webhookSecret },
                  STRIPE_PRICE_ID: { type: "text" as const, value: stripe.priceId },
                }
              : {}),
            DB: { type: "d1", id: "auth" },
            CATALOG: { type: "d1", id: "catalog" },
            CONTRIBUTIONS: { type: "r2", name: "contributions" },
            ASSET_RATE_LIMIT: {
              type: "rate-limit",
              namespace: assetRateLimit.namespaceId,
              simple: assetRateLimit.simple,
            },
            PREVIEW_RATE_LIMIT: {
              type: "rate-limit",
              namespace: previewRateLimit.namespaceId,
              simple: previewRateLimit.simple,
            },
            TELEMETRY_RATE_LIMIT: {
              type: "rate-limit",
              namespace: telemetryRateLimit.namespaceId,
              simple: telemetryRateLimit.simple,
            },
            AUTH_RATE_LIMIT: {
              type: "rate-limit",
              namespace: authRateLimit.namespaceId,
              simple: authRateLimit.simple,
            },
          },
        },
      },
      {
        dev: { outboundService },
        config: {
          name: "mailbox",
          compatibilityDate: date,
          manifest: {
            mainModule: "mailbox.js",
            modules: { "mailbox.js": { type: "esm", contents: mailbox } },
          },
        },
      },
    ],
  } satisfies MiniflareOptions;
  const worker = new Miniflare(options);
  try {
    // Miniflare keeps its assigned port across updates when both configs request port 0.
    baseUrl.value = (await worker.ready).origin;
    await worker.setOptions(options);
    await migrate?.(worker);
    return Object.assign(worker, { licenseKey: license.publicKey, built });
  } catch (error) {
    await worker.dispose();
    throw error;
  }
}

if (import.meta.main) {
  const seed = process.argv.includes("--seed-only");
  const community = seed || process.argv.includes("--community");
  const worker = await startLocal(
    process.env.BETTER_AUTH_SECRET || crypto.randomUUID(),
    process.env.EMAIL_FROM || "local@example.com",
    ({ text }) => console.log(text),
    "cloudflare",
    process.env.AXIOM_TRACES_URL
      ? {
          AXIOM_TRACES_URL: process.env.AXIOM_TRACES_URL,
          AXIOM_TRACES_DATASET: process.env.AXIOM_TRACES_DATASET ?? "",
          AXIOM_INGEST_TOKEN: process.env.AXIOM_INGEST_TOKEN ?? "",
        }
      : {},
    process.env.SITE_URL,
    undefined,
    community ? resolve(import.meta.dirname, "../../.rofoundry/community-cloud") : undefined,
  );
  if (seed) {
    const { refresh } = await import("./src/virality.ts");
    const db = await worker.getD1Database("CATALOG");
    const bucket = await worker.getR2Bucket("CONTRIBUTIONS");
    try {
      await refresh(db, bucket, Date.now());
      console.log(
        (
          await db
            .prepare(
              "SELECT r.kind, c.mime, c.status, count(*) AS files, sum(c.bytes) AS bytes FROM contribution c JOIN reference r ON c.id = r.contributionId WHERE c.status <> 'withdrawn' GROUP BY r.kind, c.mime, c.status",
            )
            .all()
        ).results,
      );
    } finally {
      await worker.dispose();
    }
  } else {
    console.log("Local Worker", (await worker.ready).origin);
    console.log("License key", worker.licenseKey);
  }
}
