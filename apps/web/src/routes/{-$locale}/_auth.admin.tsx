import { Outlet, createFileRoute, notFound, redirect } from "@tanstack/react-router";

import { AdminShell } from "@/components/admin/parts";
import { localeOfParam, messagesFor } from "@/i18n";
import { isAdmin } from "@/session";

export const Route = createFileRoute("/{-$locale}/_auth/admin")({
  beforeLoad: ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
    // The dashboard does not exist for an account that is not an admin. The Worker checks the
    // role again on every route.
    if (!isAdmin(context.session)) throw notFound();
    return { session: context.session };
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
