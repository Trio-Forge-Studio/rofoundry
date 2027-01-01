export const main = "./src/worker.ts";
export const compatibility = { date: "2026-11-24" };
export const migrations = "./drizzle";
export const databaseName = (stage: string) => `rofoundry-auth-${stage}`;
export const testTurnstile = {
  sitekey: "1x00000000000000000000AA",
  secret: "1x0000000000000000000000000000000AA",
};
export const telemetryRateLimit = {
  namespaceId: "1001",
  simple: { limit: 30, period: 60 },
} as const;
// Per visitor address and per path, so password guesses and email sends each have their own budget.
export const authRateLimit = {
  namespaceId: "1002",
  simple: { limit: 10, period: 60 },
} as const;
export const assetRateLimit = {
  namespaceId: "1003",
  simple: { limit: 30, period: 60 },
} as const;
// Thirty grids of twelve previews per account, independent of uploads and imports.
export const previewRateLimit = {
  namespaceId: "1004",
  simple: { limit: 360, period: 60 },
} as const;

export const stripeWebhookPath = "/v1/stripe/webhook";
// Each of them changes whether a payment grants the license.
export const stripeEvents = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
];

/** A new Ed25519 pair in base64: the PKCS #8 key the Worker signs with, and the raw key a hub build pins. */
export async function licenseKeyPair() {
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const base64 = async (format: "pkcs8" | "raw", key: CryptoKey) =>
    Buffer.from(await crypto.subtle.exportKey(format, key)).toString("base64");
  return {
    signingKey: await base64("pkcs8", pair.privateKey),
    publicKey: await base64("raw", pair.publicKey),
  };
}

// A workers.dev or loopback address needs no custom domain.
export function customDomain(baseUrl: string) {
  const { protocol, hostname } = new URL(baseUrl);
  return protocol === "https:" && !hostname.endsWith(".workers.dev") ? hostname : undefined;
}
