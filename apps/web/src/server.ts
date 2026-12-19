import handler, { createServerEntry } from "@tanstack/react-start/server-entry";

import { forwardToCloud, isCloudPath } from "@/cloud.server";

export default createServerEntry({
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname === "www.rofoundry.com") {
      url.hostname = "rofoundry.com";
      return Response.redirect(url.href, 301);
    }
    if (isCloudPath(url.pathname)) return forwardToCloud(request);
    const page = await handler.fetch(request);
    // Rendered pages and server functions carry the visitor's data and sometimes a refreshed
    // session cookie, so no cache may keep them.
    const response = new Response(page.body, page);
    response.headers.set("content-security-policy", "frame-ancestors 'none'");
    response.headers.set("referrer-policy", "no-referrer");
    response.headers.set("cache-control", "private, no-store");
    return response;
  },
});
