import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { auth, connectionError } from "@/auth";
import { Alert, AuthForm, Name, Password } from "@/AuthForm";
import { Label } from "@/components/ui/label";
import { getPurchaseStatus, startPurchase, type PurchaseStatus } from "@/purchase";

export const Route = createFileRoute("/_auth/account")({
  validateSearch: (search: Record<string, unknown>): { purchase?: string | undefined } => ({
    purchase: typeof search.purchase === "string" ? search.purchase : undefined,
  }),
  beforeLoad: ({ context, location }) => {
    if (!context.session) throw redirect({ to: "/sign-in", search: { next: location.href } });
    return { user: context.session.user };
  },
  loader: () => getPurchaseStatus(),
  component: Account,
});

function Account() {
  const { user } = Route.useRouteContext();
  const router = useRouter();
  return (
    <>
      <h1>Your account</h1>
      <p>{user.email}</p>
      <AuthForm
        defaultValues={{ name: user.name }}
        submit="Save name"
        done="Name saved."
        action={async (value) => {
          const { error } = await auth.updateUser({ name: value.name.trim() });
          if (!error) await router.invalidate();
          return error;
        }}
      >
        {(Field) => <Field name="name">{(field) => <Name field={field} />}</Field>}
      </AuthForm>
      <section className="border-t pt-6">
        <h2 className="mb-4 text-[1.55rem]">Change password</h2>
        <AuthForm
          defaultValues={{ currentPassword: "", password: "", revoke: true }}
          submit="Change password"
          done="Password changed."
          action={async ({ currentPassword, password, revoke }) =>
            (
              await auth.changePassword({
                currentPassword,
                newPassword: password,
                revokeOtherSessions: revoke,
              })
            ).error
          }
        >
          {(Field) => (
            <>
              <Field name="currentPassword">
                {(field) => <Password field={field} label="Current password" />}
              </Field>
              <Field name="password">
                {(field) => <Password field={field} label="New password" />}
              </Field>
              <Field name="revoke">
                {(field) => (
                  <Label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      className="size-[1.1rem] accent-primary"
                      type="checkbox"
                      name={field.name}
                      autoComplete="off"
                      checked={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.checked)}
                    />
                    Sign out other devices
                  </Label>
                )}
              </Field>
            </>
          )}
        </AuthForm>
      </section>
      <Purchases />
      <AuthForm
        defaultValues={{}}
        submit="Sign out"
        secondary
        action={async () => {
          const { error } = await auth.signOut();
          // A full load renders the home page on the server, signed out.
          if (!error) location.replace("/");
          return error;
        }}
      />
    </>
  );
}

function Purchases() {
  const [status, setStatus] = useState<PurchaseStatus | null>(Route.useLoaderData());
  const owned = status?.owned ?? false;
  // Stripe confirms a payment by webhook, a few seconds after the buyer returns here.
  const confirming = Route.useSearch().purchase === "complete";
  const [waiting, setWaiting] = useState(confirming && !owned);
  useEffect(() => {
    let stopped = false;
    let attempts = 1;
    const poll = async () => {
      const next = await getPurchaseStatus().catch(() => null);
      if (stopped) return;
      setStatus(next);
      const pending = !next?.owned && ++attempts < 20;
      setWaiting(pending);
      if (pending) setTimeout(poll, 2000);
    };
    if (confirming && !owned) setTimeout(poll, 2000);
    return () => {
      stopped = true;
    };
  }, [confirming, owned]);

  let body;
  if (waiting) body = <p role="status">Thanks! Confirming your payment…</p>;
  else if (!status) body = <Alert>{connectionError}</Alert>;
  else if (status.owned) body = <p>You own the Rofoundry lifetime license.</p>;
  else if (status.open) {
    body = (
      <div className="grid gap-4">
        <p>
          One lifetime license for the Windows app: €119.99 or US$129.99, taxes included. You pay on
          a secure Stripe page.
        </p>
        <AuthForm
          defaultValues={{}}
          submit="Buy the lifetime license"
          action={async () => {
            const result = await startPurchase();
            if ("message" in result) return result;
            location.assign(result.url);
            return null;
          }}
        />
      </div>
    );
  } else {
    body = (
      <>
        <p>You have no purchases yet.</p>
        <a className="text-primary hover:text-foreground" href="/#license">
          See the Rofoundry license
        </a>
      </>
    );
  }
  return (
    <section className="border-t pt-6">
      <h2 className="mb-4 text-[1.55rem]">Purchases</h2>
      {body}
    </section>
  );
}
