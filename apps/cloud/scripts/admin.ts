import { emailCommand } from "./d1.ts";

/** Lets an account open the site's admin page. It changes nothing when the email has no account. */
export function adminStatement(email: string, now = Date.now()) {
  return {
    sql: `INSERT OR IGNORE INTO admin (userId, createdAt) SELECT id, ? FROM user WHERE email = ?`,
    params: [now, email.trim().toLowerCase()],
  };
}

if (import.meta.main)
  await emailCommand(
    "admin.ts",
    adminStatement,
    (email) => `${email} can now open the admin page.`,
    (email) => `Nothing changed: ${email} has no account or is already an admin.`,
  );
