import { createAccessControl } from "better-auth/plugins/access";

// What Better Auth's admin plugin lets each role do. An admin manages accounts from the site's
// dashboard: it lists and reads them, bans them, signs them out, signs in as them and sets roles.
// No role creates or deletes an account or sets its password, email or phone, so the plugin's
// endpoints for those refuse everyone.
export const ac = createAccessControl({
  user: ["list", "get", "ban", "impersonate", "set-role"],
  session: ["list", "revoke"],
} as const);

export const roles = {
  admin: ac.newRole({
    user: ["list", "get", "ban", "impersonate", "set-role"],
    session: ["list", "revoke"],
  }),
  user: ac.newRole({ user: [], session: [] }),
};

export const adminRole = "admin";

/** True when a comma-separated `role`, as the plugin stores it, includes admin. */
export const isAdmin = (role: string | null | undefined) =>
  (role ?? "").split(",").includes(adminRole);
