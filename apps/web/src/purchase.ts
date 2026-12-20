import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

import { apiOrigin } from "@/cloud.server";

// Mirrors /v1/purchase in packages/contracts/src/cloud.ts.
export interface PurchaseStatus {
  open: boolean;
  owned: boolean;
  license: {
    purchasedAt: string;
    // An invitation or the grant script gave it, so there is no payment.
    granted: boolean;
    amount: number | null;
    currency: string | null;
    receiptUrl: string | null;
  } | null;
}

// The fixed link that each stable release rewrites. See publish-downloads.ts in apps/desktop.
export const installerUrl = "https://download.rofoundry.com/win/Rofoundry-Setup-x64.exe";

// Reads the visitor's purchases from the cloud Worker with the cookie of the current request.
// Resolves to null when the cloud Worker cannot answer within 5 seconds.
export const getPurchaseStatus = createServerFn({ method: "GET" }).handler(
  async (): Promise<PurchaseStatus | null> => {
    const cookie = getRequestHeader("cookie");
    const response = await fetch(new URL("/v1/purchase", apiOrigin()), {
      headers: cookie ? { cookie } : {},
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!response?.ok) return null;
    const body = await response.json().catch(() => null);
    if (!body) return null;
    const { license } = body;
    return {
      open: body.open === true,
      owned: body.owned === true,
      license: license
        ? {
            purchasedAt: String(license.purchasedAt),
            granted: license.granted === true,
            amount: typeof license.amount === "number" ? license.amount : null,
            currency: typeof license.currency === "string" ? license.currency : null,
            receiptUrl: typeof license.receiptUrl === "string" ? license.receiptUrl : null,
          }
        : null,
    };
  },
);

// Resolves to the Stripe Checkout address, or to the cloud Worker's message for the buyer.
// The message is undefined when the Worker sent none, and the page shows its own.
// The Worker's own message is English, so the page shows its status in the page's language.
export async function startPurchase(): Promise<{ url: string } | { status: number }> {
  const response = await fetch("/v1/purchase", { method: "POST" });
  const body = await response.json().catch(() => ({}));
  if (response.status === 201 && typeof body.url === "string") return { url: body.url };
  return { status: response.status };
}
