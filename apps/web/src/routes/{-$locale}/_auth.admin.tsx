import { Outlet, createFileRoute, notFound, redirect } from "@tanstack/react-router";

import { getAdminAccess } from "@/admin";
import { AdminShell } from "@/components/admin/parts";
import { localeOfParam, messagesFor } from "@/i18n";

export const Route = createFileRoute("/{-$locale}/_auth/admin")({
  beforeLoad: async ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
    // The dashboard does not exist for an account that is not an admin.
    if (!(await getAdminAccess())) throw notFound();
  },
  head: ({ params }) => ({
    meta: [{ title: messagesFor(localeOfParam(params.locale)).admin.title }],
  }),
  component: Admin,
});

function Admin() {
  return (
    <AdminShell>
      <Outlet />
    </AdminShell>
  );
}
