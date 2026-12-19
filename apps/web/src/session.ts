import { createServerFn } from "@tanstack/react-start";
import { appendResponseHeader, getRequestHeader } from "@tanstack/react-start/server";

import { apiOrigin } from "@/cloud.server";

// The part of Better Auth's get-session answer that the site reads.
export interface Session {
  user: { id: string; name: string; email: string };
  // The session's id, not its token: the account page marks the current device with it.
  session: { id: string };
}

// Reads the visitor's session from the cloud Worker with the cookie of the current request.
export const getSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<Session | null> => {
    const cookie = getRequestHeader("cookie");
    if (!cookie) return null;
    // A page renders signed out rather than failing or hanging when the cloud Worker cannot answer.
    const response = await fetch(new URL("/api/auth/get-session", apiOrigin()), {
      headers: { cookie },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!response) return null;
    // Better Auth refreshes the cookie when the session nears its update age.
    for (const value of response.headers.getSetCookie()) appendResponseHeader("set-cookie", value);
    if (!response.ok) return null;
    const body = await response.json().catch(() => null);
    if (!body?.user || !body.session) return null;
    // The answer also holds the session token, IP address and user agent. TanStack serialises
    // this result into the page and into server-function responses, so only these fields leave.
    const { user, session } = body;
    return {
      user: { id: user.id, name: user.name, email: user.email },
      session: { id: session.id },
    };
  },
);
