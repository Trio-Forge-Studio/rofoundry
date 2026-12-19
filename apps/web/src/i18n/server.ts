import {
  defaultLocale,
  localeCookie,
  localeOfTag,
  locales,
  localizePath,
  negotiate,
  splitLocale,
} from "./locales.ts";

const year = 60 * 60 * 24 * 365;

function readCookie(header: string | null, name: string) {
  for (const part of (header ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

/**
 * Sends a page request to the visitor's language. The first visit takes it from Accept-Language
 * and remembers it in a cookie; later visits follow the cookie. A URL with the French prefix
 * always renders French, and `/en-US/…` picks English. Requests for anything but a page pass.
 */
export function routeLocale(request: Request): { redirect?: string; cookie?: string } {
  if (request.method !== "GET" && request.method !== "HEAD") return {};
  if (!request.headers.get("accept")?.includes("text/html")) return {};
  const url = new URL(request.url);
  const saved = localeOfTag(readCookie(request.headers.get("cookie"), localeCookie));
  const remember = (locale: (typeof locales)[keyof typeof locales]["tag"]) =>
    `${localeCookie}=${locale}; Path=/; Max-Age=${year}; SameSite=Lax` +
    (url.protocol === "https:" ? "; Secure" : "");
  const { locale, prefix, path } = splitLocale(url.pathname);
  const target = (to: keyof typeof locales) => localizePath(to, path) + url.search;
  if (locale === defaultLocale) {
    // English has no prefix: /en-US/… is the switcher's way to pick it.
    return { redirect: target(defaultLocale), cookie: remember(locales[defaultLocale].tag) };
  }
  if (locale) {
    if (prefix !== locales[locale].tag) return { redirect: target(locale) };
    return saved ? {} : { cookie: remember(locales[locale].tag) };
  }
  const preferred = saved ?? negotiate(request.headers.get("accept-language"));
  return {
    ...(preferred === defaultLocale ? {} : { redirect: target(preferred) }),
    ...(saved ? {} : { cookie: remember(locales[preferred].tag) }),
  };
}
