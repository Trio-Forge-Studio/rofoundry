export const locales = {
  en: { tag: "en-US", label: "English", og: "en_US" },
  fr: { tag: "fr-FR", label: "Français", og: "fr_FR" },
} as const;
export type Locale = keyof typeof locales;
export type LocaleTag = (typeof locales)[Locale]["tag"];

// English pages carry no prefix. Every other locale's pages start with its tag, as in /fr-FR/account.
export const defaultLocale: Locale = "en";
// Remembers the language of the first visit, or the one picked in the language switcher.
export const localeCookie = "locale";

/** Every locale, in the order the language switcher lists them. */
export const localeList = ["en", "fr"] as const satisfies readonly Locale[];

const entries = localeList.map((locale) => [locale, locales[locale]] as const);

/** The locale whose tag is `tag`, compared without case. */
export function localeOfTag(tag: string | undefined): Locale | undefined {
  const wanted = tag?.toLowerCase();
  return entries.find(([, entry]) => entry.tag.toLowerCase() === wanted)?.[0];
}

/** The locale of the `{-$locale}` path parameter. Anything but a prefixed locale's exact tag is English. */
export function localeOfParam(param: string | undefined): Locale {
  const locale = localeOfTag(param);
  return locale && locale !== defaultLocale && locales[locale].tag === param
    ? locale
    : defaultLocale;
}

/** The `{-$locale}` path parameter of a locale: none for English. */
export function localeParam(locale: Locale): string | undefined {
  return locale === defaultLocale ? undefined : locales[locale].tag;
}

/** `path`, which starts with "/", in `locale`: `/fr-FR/account`, or `/account` for English. */
export function localizePath(locale: Locale, path: string): string {
  const param = localeParam(locale);
  if (!param) return path;
  return path === "/" ? `/${param}` : `/${param}${path}`;
}

/** Splits the locale prefix off a pathname. `prefix` is the segment as written, if it names a locale. */
export function splitLocale(pathname: string): {
  locale: Locale | undefined;
  prefix: string | undefined;
  path: string;
} {
  const [, first, ...rest] = pathname.split("/");
  const locale = localeOfTag(first);
  if (!locale) return { locale: undefined, prefix: undefined, path: pathname };
  return { locale, prefix: first, path: "/" + rest.join("/") };
}

/** The supported locale an Accept-Language header prefers most, matched on the language alone. */
export function negotiate(acceptLanguage: string | null | undefined): Locale {
  const ranked = (acceptLanguage ?? "")
    .split(",")
    .map((part, index) => {
      const [range = "", ...params] = part.trim().split(";");
      const q = params.map((param) => /^\s*q=([\d.]+)\s*$/.exec(param)?.[1]).find(Boolean);
      return {
        language: range.trim().split("-")[0]?.toLowerCase() ?? "",
        q: q ? Number(q) : 1,
        index,
      };
    })
    .filter(({ language, q }) => language && q > 0)
    .toSorted((a, b) => b.q - a.q || a.index - b.index);
  for (const { language } of ranked) {
    const match = entries.find(([, { tag }]) => tag.split("-")[0]?.toLowerCase() === language);
    if (match) return match[0];
  }
  return defaultLocale;
}
