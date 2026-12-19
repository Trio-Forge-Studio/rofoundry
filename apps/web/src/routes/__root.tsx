import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";

import { textFonts } from "@/fonts";
import { getSession } from "@/session";
import styles from "@/styles.css?url";

export const Route = createRootRoute({
  // Every route reads `context.session`. Each load reads it again, so a session that ended on
  // the server shows as ended; hovering a link preloads the next one.
  beforeLoad: async () => ({ session: await getSession() }),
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
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body id="top">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
