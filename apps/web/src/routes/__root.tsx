import type { QueryClient } from "@tanstack/react-query";
import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
  useLocation,
} from "@tanstack/react-router";
import { useState } from "react";

import { stopImpersonating } from "@/admin";
import { textFonts } from "@/fonts";
import {
  locales,
  localizePath,
  splitLocale,
  useLocale,
  useLocalePath,
  useMessages,
  type Locale,
} from "@/i18n";
import { purchaseQuery, sessionQuery } from "@/queries";
import { HOME } from "@/seo";
import styles from "@/styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Every route reads `context.session`. A navigation reuses an answer younger than 30 seconds:
  // the Worker checks the session again on every request, so a stale one shows no data.
  beforeLoad: async ({ context: { queryClient }, matches }) => {
    const session = queryClient.fetchQuery(sessionQuery);
    // The server reads the account page's purchase at the same time as the session. The browser must
    // not: it cannot tell whether anyone is signed in, and the page would show a cached null as a
    // failed read.
    if (
      typeof window === "undefined" &&
      matches.some(({ routeId }) => routeId === "/{-$locale}/_auth/account")
    )
      void queryClient.prefetchQuery(purchaseQuery);
    return { session: await session };
  },
  head: () => ({
    meta: [
      { charSet: "UTF-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "color-scheme", content: "light" },
      { name: "theme-color", content: "#ede8f8" },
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
        <ImpersonationBar />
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

// While an admin is signed in as an account, every page says so and offers the way back.
function ImpersonationBar() {
  const { session } = Route.useRouteContext();
  const t = useMessages().site;
  const localePath = useLocalePath();
  const [busy, setBusy] = useState(false);
  if (!session?.session.impersonatedBy) return null;
  const { id, email } = session.user;
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-4 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-full bg-rail px-5 py-2 text-sm text-rail-foreground"
    >
      <span className="wrap-anywhere">{t.impersonating(email)}</span>
      <button
        type="button"
        className="font-semibold text-white underline underline-offset-4"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          const error = await stopImpersonating();
          // A full load renders the dashboard on the server as the admin again.
          if (!error) location.assign(localePath("/admin/users/" + id));
          else setBusy(false);
        }}
      >
        {t.stopImpersonating}
      </button>
    </div>
  );
}

function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-[46rem] px-5 pt-16 text-base">
      <p>{useMessages().site.notFound}</p>
    </main>
  );
}
