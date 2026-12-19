// The license price in euro cents, VAT included. Mirrors lifetimePrice in
// packages/contracts/src/cloud.ts. Checkout converts it for buyers who pay in another currency.
export const lifetimePrice = 11999;

/** `amount`, in minor units, as `tag` writes it. */
export function money(tag: string, amount: number, currency: string) {
  return new Intl.NumberFormat(tag, { style: "currency", currency }).format(amount / 100);
}
