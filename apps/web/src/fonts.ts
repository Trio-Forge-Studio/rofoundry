import display from "@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2?url";
import sans from "@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url";

/**
 * Preloads start the fonts with the stylesheet instead of after it, so the first paint has them.
 * They must be the files that `styles.css` names, or the browser downloads each font twice.
 */
const preload = (href: string) =>
  ({ rel: "preload", href, as: "font", type: "font/woff2", crossOrigin: "anonymous" }) as const;

export const textFonts = [preload(sans), preload(display)];
