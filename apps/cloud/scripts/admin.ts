import { emailCommand } from "./d1.ts";

/**
 * Gives an account the admin role of Better Auth's admin plugin, which opens the site's admin
 * dashboard. It changes nothing when the email has no account or the account is already an admin.
 * An admin gives the role to others from the dashboard.
 */
export function adminStatement(email: string) {
  return {
    sql: `UPDATE user SET role = 'admin', updatedAt = ?
WHERE email = ? AND ',' || coalesce(role, '') || ',' NOT LIKE '%,admin,%'`,
    params: [Date.now(), email.trim().toLowerCase()],
  };
}

if (import.meta.main)
  await emailCommand(
    "admin.ts",
    adminStatement,
    (email) => `${email} is now an admin.`,
    (email) => `Nothing changed: ${email} has no account or is already an admin.`,
  );
