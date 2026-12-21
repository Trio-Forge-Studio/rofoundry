import { createRouter, stringifySearchWith } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";

import { createQueryClient } from "./queries.ts";
import { routeTree } from "./routeTree.gen.ts";

// The server calls this once per request, so each visitor's cache stays on its own request.
export function getRouter() {
  const queryClient = createQueryClient();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    // Search values stay strings: the default parser turns a device code like 234567E8 into a number.
    parseSearch: (search) => Object.fromEntries(new URLSearchParams(search)),
    stringifySearch: stringifySearchWith(String),
    scrollRestoration: true,
    defaultPreload: "intent",
    // Loaders always run and ask the query cache, which decides what is fresh.
    defaultPreloadStaleTime: 0,
    // A page whose data is not cached shows its skeleton after a short wait, long enough to
    // skip it on a fast answer, and keeps it long enough not to flash.
    defaultPendingMs: 150,
    defaultPendingMinMs: 300,
  });
  // Sends the queries the server ran with the page, and gives the app its QueryClientProvider.
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
