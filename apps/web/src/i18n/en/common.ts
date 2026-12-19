export const common = {
  connectionError: "Could not reach Rofoundry. Check your connection and try again.",
  unknownError: "Something went wrong. Please try again.",
  // Better Auth and Turnstile error codes, as the cloud Worker answers them.
  errors: {
    MISSING_RESPONSE: "Complete the security check and try again.",
    VERIFICATION_FAILED: "The security check failed. Please try again.",
    UNKNOWN_ERROR: "Could not verify the security check. Please try again.",
    INVALID_EMAIL: "Enter a valid email address.",
    INVALID_EMAIL_OR_PASSWORD: "Check your email and password and try again.",
    EMAIL_NOT_VERIFIED: "Verify your email before signing in.",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
      "An account with this email already exists. Try signing in.",
    PASSWORD_TOO_SHORT: "Use at least 8 characters for your password.",
    PASSWORD_TOO_LONG: "Use at most 128 characters for your password.",
    INVALID_PASSWORD: "Your current password is incorrect.",
    INVALID_TOKEN: "This link is invalid or has expired.",
  } as Record<string, string>,
};
