import { useParams } from "@tanstack/react-router";

import { en, type Messages } from "./en/index.ts";
import fr from "./fr/index.ts";
import {
  localeCookie,
  localeOfParam,
  localeParam,
  locales,
  localizePath,
  type Locale,
} from "./locales.ts";

export type { Messages };
export * from "./locales.ts";

// Both catalogs ship in the bundle: the server renders either language and the page hydrates
// with the same text, without waiting for a chunk.
const catalogs: Record<Locale, Messages> = { en, fr };

export const messagesFor = (locale: Locale): Messages => catalogs[locale];

/** The locale of the current page, from its `{-$locale}` path parameter. */
export function useLocale(): Locale {
  const { locale } = useParams({ strict: false });
  return localeOfParam(locale);
}

export const useMessages = (): Messages => catalogs[useLocale()];

/** Turns a site path such as "/account" into the current locale's path. */
export function useLocalePath(): (path: string) => string {
  const locale = useLocale();
  return (path) => localizePath(locale, path);
}

/** The `{-$locale}` parameter that keeps a `<Link>` or `redirect` in the current locale. */
export function useLocaleParams(): { locale: string | undefined } {
  return { locale: localeParam(useLocale()) };
}

export function rememberLocale(locale: Locale) {
  document.cookie = `${localeCookie}=${locales[locale].tag}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
