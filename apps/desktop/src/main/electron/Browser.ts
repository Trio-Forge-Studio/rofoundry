import { log } from "@rofoundry/contracts/diagnostics";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { webAddress } from "../../shared/links.ts";

class BrowserError extends Schema.TaggedError<BrowserError>()("BrowserError", {}) {}

/**
 * Hands the address of a web page to `open`, which starts the default browser. Any other address
 * is dropped. Without `open` it names the page instead: a headless or smoke run must not take over
 * the desktop.
 */
export const browse = Effect.fn("Browser.browse")(function* (
  address: string,
  open: ((url: string) => Promise<void>) | undefined,
) {
  const url = webAddress(address);
  if (url === undefined) return;
  yield* open
    ? Effect.tryPromise({ try: () => open(url), catch: () => new BrowserError() }).pipe(
        Effect.tapError(() => log("link.failed")),
        Effect.ignore,
      )
    : Console.log("link " + url);
});

/**
 * True when a download saves a file the hub's own page made, such as a film or a theme. Chromium
 * would fetch and save any other address, such as a link clicked with Alt, without asking the main
 * process.
 */
export const isOwnDownload = (url: string, rendererUrl: string) => {
  const page = URL.parse(rendererUrl);
  return (
    page !== null &&
    url.startsWith("blob:" + (page.protocol === "file:" ? "file://" : page.origin) + "/")
  );
};
