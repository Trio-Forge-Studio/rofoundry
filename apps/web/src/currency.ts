import { useLoaderData } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader } from "@tanstack/react-start/server";

import { useLocale, type Locale } from "@/i18n";

export type Currency = "EUR" | "USD";

// Minor units, VAT included. Mirrors lifetimePrice in packages/contracts/src/cloud.ts.
export const lifetimePrice: Record<Currency, number> = { EUR: 11999, USD: 12999 };

// Countries and territories that pay in US dollars. Checkout charges them the dollar price and
// converts the euro price for every other country, so the site shows them the same.
const dollarCountries = new Set([
  "US",
  "AS",
  "GU",
  "MP",
  "PR",
  "UM",
  "VI",
  "BQ",
  "EC",
  "FM",
  "IO",
  "MH",
  "PA",
  "PW",
  "SV",
  "TC",
  "TL",
  "VG",
]);

/**
 * The currency to show a visitor from `country`, an ISO 3166 code. Without a known country,
 * as in local development, English pages show dollars and French pages show euros.
 */
export function currencyFor(country: string | null, locale: Locale): Currency {
  if (!country || country === "XX" || country === "T1") return locale === "en" ? "USD" : "EUR";
  return dollarCountries.has(country.toUpperCase()) ? "USD" : "EUR";
}

/** `amount`, in minor units, as `tag` writes it. */
export function money(tag: string, amount: number, currency: string) {
  return new Intl.NumberFormat(tag, { style: "currency", currency }).format(amount / 100);
}

// The visitor's country, from Cloudflare's geolocation of their IP address.
export const getCountry = createServerFn({ method: "GET" }).handler(
  async (): Promise<string | null> => {
    const { cf } = getRequest() as Request & { cf?: { country?: unknown } };
    const country = typeof cf?.country === "string" ? cf.country : getRequestHeader("cf-ipcountry");
    return country ?? null;
  },
);

/** The currency of the visitor, from the country that the root route loads once per visit. */
export function useCurrency(): Currency {
  const country = useLoaderData({ from: "__root__" });
  return currencyFor(country, useLocale());
}
