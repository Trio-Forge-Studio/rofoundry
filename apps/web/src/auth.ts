import { deviceAuthorizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { localizePath, type Locale, type Messages } from "@/i18n";

// The site forwards /api/auth to the cloud Worker, so the client uses its default, the page's own
// origin.
export const auth = createAuthClient({
  plugins: [deviceAuthorizationClient()],
});

/** The message for a Better Auth or Turnstile error, in the page's language. */
export function errorMessage(
  error: { code?: string | undefined; message?: string | undefined },
  messages: Messages,
) {
  return messages.common.errors[error.code ?? ""] ?? error.message ?? messages.common.unknownError;
}

// Where the link in a verification email lands: the sign-in page, which then goes on to `next`.
export function verificationURL(locale: Locale, next?: string) {
  const url = new URL(localizePath(locale, "/sign-in"), location.origin);
  if (next) url.searchParams.set("next", next);
  url.searchParams.set("verified", "1");
  return url.href;
}
