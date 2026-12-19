import { HeadContent, Scripts, createRootRoute, useLocation } from "@tanstack/react-router";

import { getCountry } from "@/currency";
import { textFonts } from "@/fonts";
import { locales, localizePath, splitLocale, useLocale, useMessages, type Locale } from "@/i18n";
import { getSession } from "@/session";
import { HOME } from "@/seo";
import styles from "@/styles.css?url";

export const Route = createRootRoute({
  // Every route reads `context.session`. Each load reads it again, so a session that ended on
  // the server shows as ended; hovering a link preloads the next one.
  beforeLoad: async () => ({ session: await getSession() }),
  // The country picks the currency of the prices. It stays the same for the whole visit.
  loader: () => getCountry(),
  staleTime: Infinity,
  head: () => ({
    meta: [
      { charSet: "UTF-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "color-scheme", content: "dark" },
      { name: "theme-color", content: "#0a0a09" },
    ],
    links: [
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "stylesheet", href: styles },
      ...textFonts,
    ],
  }),
  shellComponent: Shell,
  notFoundComponent: NotFound,
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <html lang={locales[useLocale()].tag}>
      <head>
        <HeadContent />
        <LocaleLinks />
      </head>
      <body id="top">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// The canonical address of the page in its own language, and the same page in each language.
function LocaleLinks() {
  const locale = useLocale();
  const { path } = splitLocale(useLocation().pathname);
  const url = (to: Locale) => new URL(localizePath(to, path), HOME).href;
  return (
    <>
      <link rel="canonical" href={url(locale)} />
      {(["en", "fr"] as const).map((key) => (
        <link key={key} rel="alternate" hrefLang={locales[key].tag} href={url(key)} />
      ))}
      <link rel="alternate" hrefLang="x-default" href={url("en")} />
    </>
  );
}

function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-[46rem] px-5 pt-16 text-base">
      <p>{useMessages().site.notFound}</p>
    </main>
  );
}
