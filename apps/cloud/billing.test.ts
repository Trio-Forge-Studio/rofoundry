import assert from "node:assert/strict";
import { PurchaseStatus, purchasePath } from "@rofoundry/contracts/cloud";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { signUp } from "./flow.ts";
import { fakeStripe } from "./fake-stripe.ts";
import { localSite, startLocal } from "./local.ts";

test(
  "a payment grants the license and a refund or lost dispute revokes it",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const stripe = fakeStripe();
    const mail: string[] = [];
    const worker = await startLocal(
      crypto.randomUUID(),
      "accounts@example.com",
      ({ text }) => void mail.push(text),
      "cloudflare",
      {},
      localSite,
      stripe.local,
    );
    onTestFinished(() => worker.dispose());
    const { origin } = await worker.ready;

    const email = "buyer@example.com";
    const { user, cookie } = await signUp(origin, localSite, () => mail.at(-1), email, "Buyer");

    const purchase = (method = "GET", headers: Record<string, string> = {}) =>
      fetch(origin + purchasePath, { method, headers: { cookie, ...headers } });
    const status = async () =>
      Schema.decodeUnknownSync(PurchaseStatus)(await (await purchase()).json());
    const owned = async () => (await status()).owned;

    expect((await fetch(origin + purchasePath)).status).toBe(401);
    expect(await status()).toEqual({ open: true, owned: false, license: null });
    expect((await purchase("POST")).status).toBe(403);

    const started = await purchase("POST", { origin: localSite });
    expect(started.status).toBe(201);
    expect(await started.json()).toEqual({ url: stripe.state.session.url });
    const [created] = stripe.state.created;
    assert(created);
    const { params, idempotencyKey } = created;
    const entitlementId = params.get("metadata[entitlement_id]");
    expect(entitlementId).toBeTruthy();
    expect(idempotencyKey).toBe(entitlementId);
    expect(Object.fromEntries(params)).toMatchObject({
      mode: "payment",
      "managed_payments[enabled]": "true",
      "line_items[0][price]": stripe.local.priceId,
      "line_items[0][quantity]": "1",
      client_reference_id: user.id,
      customer_email: email,
      "payment_intent_data[metadata][entitlement_id]": entitlementId,
      success_url: `${localSite}/account?purchase=complete`,
      cancel_url: `${localSite}/account`,
    });

    const session = { id: stripe.state.session.id, object: "checkout.session" };
    const charge = { id: "ch_local", object: "charge", payment_intent: stripe.state.intent.id };
    const dispute = { id: "du_local", object: "dispute", payment_intent: stripe.state.intent.id };
    expect(
      (
        await stripe.deliver(
          origin,
          "evt_forged",
          "checkout.session.completed",
          session,
          "whsec_other",
        )
      ).status,
    ).toBe(400);

    // The buyer pays, and the dispute reaches the Worker before the completed session.
    stripe.pay();
    stripe.state.disputes = [{ id: "du_local", status: "needs_response" }];
    expect(
      (await stripe.deliver(origin, "evt_dispute", "charge.dispute.created", dispute)).status,
    ).toBe(200);
    expect(await owned()).toBe(false);
    expect(
      (await stripe.deliver(origin, "evt_paid", "checkout.session.completed", session)).status,
    ).toBe(200);
    expect(await owned()).toBe(false);

    stripe.state.disputes = [{ id: "du_local", status: "won" }];
    expect((await stripe.deliver(origin, "evt_won", "charge.dispute.closed", dispute)).status).toBe(
      200,
    );
    expect(await status()).toEqual({
      open: true,
      owned: true,
      license: {
        purchasedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        granted: false,
        amount: 11999,
        currency: "eur",
        receiptUrl: "https://pay.stripe.com/receipts/local",
      },
    });
    expect((await purchase("POST", { origin: localSite })).status).toBe(409);

    // A repeated event changes nothing and calls Stripe no more.
    const calls = stripe.state.calls.length;
    stripe.state.refunded = true;
    expect(
      (await stripe.deliver(origin, "evt_paid", "checkout.session.completed", session)).status,
    ).toBe(200);
    expect(stripe.state.calls).toHaveLength(calls);
    expect(await owned()).toBe(true);

    // Stripe is down: the event fails, and its redelivery applies the refund.
    stripe.state.down = true;
    expect((await stripe.deliver(origin, "evt_refund", "charge.refunded", charge)).status).toBe(
      500,
    );
    expect(await owned()).toBe(true);
    stripe.state.down = false;
    expect((await stripe.deliver(origin, "evt_refund", "charge.refunded", charge)).status).toBe(
      200,
    );
    expect(await owned()).toBe(false);
  },
);

test(
  "a purchase request leaves a due session refresh to the session read",
  { timeout: 60000 },
  async ({ onTestFinished }) => {
    const stripe = fakeStripe();
    const mail: string[] = [];
    const worker = await startLocal(
      crypto.randomUUID(),
      "accounts@example.com",
      ({ text }) => void mail.push(text),
      "cloudflare",
      {},
      localSite,
      stripe.local,
    );
    onTestFinished(() => worker.dispose());
    const { origin } = await worker.ready;
    const email = "buyer@example.com";
    const { cookie } = await signUp(origin, localSite, () => mail.at(-1), email, "Buyer");
    const db = await worker.getD1Database("DB");
    const row = () =>
      db.prepare("SELECT expiresAt, updatedAt FROM session").first<{ expiresAt: number }>();
    // A session lasts seven days, and Better Auth refreshes it once it is a day old.
    const day = 24 * 60 * 60 * 1000;
    await db
      .prepare("UPDATE session SET expiresAt = ?, updatedAt = ?")
      .bind(Date.now() + 5 * day, Date.now() - 2 * day)
      .run();
    const due = await row();
    assert(due);

    const purchase = (method: string) =>
      fetch(origin + purchasePath, { method, headers: { cookie, origin: localSite } });
    expect((await purchase("GET")).status).toBe(200);
    expect(await row()).toEqual(due);
    expect((await purchase("POST")).status).toBe(201);
    expect(await row()).toEqual(due);

    const read = await fetch(origin + "/api/auth/get-session", { headers: { cookie } });
    expect(read.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(/session_token=[^;]+;.*Max-Age=604800/),
    );
    expect((await row())?.expiresAt).toBeGreaterThan(due.expiresAt);
  },
);

test("a stage without Stripe sells nothing", { timeout: 60000 }, async ({ onTestFinished }) => {
  const worker = await startLocal(crypto.randomUUID(), "accounts@example.com", () => {});
  onTestFinished(() => worker.dispose());
  const { origin } = await worker.ready;
  const { deliver } = fakeStripe();
  expect((await deliver(origin, "evt_any", "checkout.session.completed", {})).status).toBe(404);
});
