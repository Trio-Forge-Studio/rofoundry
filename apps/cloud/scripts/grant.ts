import { hubProduct } from "@rofoundry/contracts/cloud";
import { emailCommand } from "./d1.ts";

/**
 * A license with no payment and no email, for the owner or a test. The admin page sends an
 * invitation instead. It changes nothing when the email has no account or the account already
 * owns the license. The Stripe webhook finds rows by the entitlement id in a payment's metadata,
 * so it never touches this one.
 */
export function grantStatement(email: string, now = Date.now()) {
  return {
    sql: `INSERT INTO entitlement (id, userId, product, status, createdAt, updatedAt)
SELECT ?, id, ?, 'active', ?, ? FROM user
WHERE email = ? AND NOT EXISTS (
  SELECT 1 FROM entitlement WHERE userId = user.id AND product = ? AND status = 'active'
)`,
    params: [crypto.randomUUID(), hubProduct, now, now, email.trim().toLowerCase(), hubProduct],
  };
}

if (import.meta.main)
  await emailCommand(
    "grant.ts",
    grantStatement,
    (email) => `Granted the license to ${email}.`,
    (email) => `Nothing changed: ${email} has no account or already owns the license.`,
  );
