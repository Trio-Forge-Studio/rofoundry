import { getRequestHeader, getRequestHeaders } from "@tanstack/react-start/server";
import { getSessionCookie } from "better-auth/cookies";
import { env } from "cloudflare:workers";

import { record } from "@/parse";

export function apiOrigin() {
  return env.API_ORIGIN;
}

/**
 * The current request's cookies when one of them is Better Auth's session cookie. Without it nobody
 * is signed in, so the site does not ask the cloud Worker.
 */
export const sessionCookie = () =>
  getSessionCookie(getRequestHeaders()) ? getRequestHeader("cookie") : undefined;

// The cloud Worker answers these paths. The site forwards them, so the session cookie that the
// cloud Worker sets belongs to the site's own host.
export function isCloudPath(p: string) {
  return (
    p.startsWith("/api/auth/") ||
    p.startsWith("/v1/admin/") ||
    ["/v1/purchase", "/v1/config", "/v1/invite", "/v1/admin"].includes(p)
  );
}

export function forwardToCloud(request: Request) {
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(
    [...request.headers].filter(
      ([name]) =>
        name !== "host" &&
        name !== "x-real-ip" &&
        !name.startsWith("x-forwarded-") &&
        !name.startsWith("cf-"),
    ),
  );
  // The API reads the visitor's address from CF-Connecting-IP. Cloudflare sets that header on a
  // request from a Worker on the same zone to the caller's X-Real-IP.
  const client = request.headers.get("cf-connecting-ip");
  if (client) headers.set("x-real-ip", client);
  // An unreachable API answers 503: the cloud Worker itself answers 502 when email delivery fails.
  return fetch(new URL(pathname + search, apiOrigin()), {
    method: request.method,
    headers,
    body: request.body,
    redirect: "manual",
  }).catch(() => new Response(null, { status: 503 }));
}

/** Asks the cloud Worker with the cookie of the current request, or null after 5 seconds. */
export function fetchCloud(path: string) {
  const cookie = getRequestHeader("cookie");
  return fetch(new URL(path, apiOrigin()), {
    headers: cookie ? { cookie } : {},
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
}

/**
 * Reads from the cloud Worker on the server, with the cookie of the current request. Resolves to
 * the status when the Worker refuses or answers without a body, and to 0 when it cannot answer
 * within 5 seconds.
 */
export async function readCloud(path: string): Promise<Record<string, unknown> | number> {
  const response = await fetchCloud(path);
  if (!response) return 0;
  if (!response.ok || response.status === 204) return response.status;
  const body: unknown = await response.json().catch(() => null);
  return body ? record(body) : 0;
}
