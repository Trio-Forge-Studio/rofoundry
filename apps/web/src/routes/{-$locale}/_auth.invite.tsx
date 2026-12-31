import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { auth } from "@/auth";
import { Alert } from "@/AuthForm";
import { Split } from "@/components/Split";
import { Button, buttonVariants } from "@/components/ui/button";
import { localeOfParam, messagesFor, useLocaleParams, useLocalePath, useMessages } from "@/i18n";
import { acceptInvite } from "@/invites";
import { cn } from "@/lib/utils";
import { inviteQuery, sessionQuery } from "@/queries";

export const Route = createFileRoute("/{-$locale}/_auth/invite")({
  validateSearch: (search: Record<string, unknown>): { token?: string | undefined } => ({
    token: typeof search.token === "string" ? search.token : undefined,
  }),
  loaderDeps: ({ search }) => ({ token: search.token ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(inviteQuery(deps.token)),
  head: ({ params }) => ({
    meta: [{ title: messagesFor(localeOfParam(params.locale)).invite.title }],
  }),
  component: InvitePage,
});

const action = cn(buttonVariants(), "key-big");

function InvitePage() {
  const messages = useMessages();
  const t = messages.invite;
  const { session } = Route.useRouteContext();
  const { token = "" } = Route.useSearch();
  const { data: invite } = useSuspenseQuery(inviteQuery(token));
  const localeParams = useLocaleParams();
  const localePath = useLocalePath();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string>();

  const refused = (reason: string) => <Split title={t.heading} lead={<p>{reason}</p>} />;
  if (typeof invite === "number")
    return refused(invite === 404 ? t.invalid : messages.common.connectionError);

  const mine = session?.user.email.toLowerCase() === invite.email;
  if (accepted || (invite.state === "accepted" && mine))
    return (
      <Split
        title={t.accepted}
        action={
          <a className={action} href={localePath("/account")}>
            {t.goToAccount}
          </a>
        }
      />
    );
  if (invite.state === "accepted") return refused(t.taken);
  if (invite.state !== "pending") return refused(t.expired);

  const lead = <p>{t.forEmail(invite.email)}</p>;
  if (!session) {
    const next = localePath("/invite") + "?token=" + encodeURIComponent(token);
    return (
      <Split
        title={t.heading}
        lead={lead}
        action={
          <Link
            className={action}
            to={invite.account ? "/{-$locale}/sign-in" : "/{-$locale}/sign-up"}
            params={localeParams}
            search={{ next, email: invite.email }}
          >
            {invite.account ? t.signIn : t.createAccount}
          </Link>
        }
      />
    );
  }
  if (!mine) {
    return (
      <Split
        title={t.heading}
        lead={<p>{t.wrongAccount(invite.email, session.user.email)}</p>}
        action={
          <Button
            className="key-big"
            onClick={async () => {
              await auth.signOut().catch(() => undefined);
              // The page reads the session from the route context, which the root route fills.
              await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
              await router.invalidate();
            }}
          >
            {t.signOut}
          </Button>
        }
      />
    );
  }
  return (
    <Split
      title={t.heading}
      lead={lead}
      action={
        <>
          <Button
            className="key-big"
            disabled={pending}
            aria-busy={pending}
            onClick={async () => {
              setPending(true);
              setFailure(undefined);
              const status = await acceptInvite(token);
              setPending(false);
              if (status === 200) return setAccepted(true);
              if (status === 410) return queryClient.invalidateQueries(inviteQuery(token));
              setFailure(status === 0 ? messages.common.connectionError : t.acceptFailed);
            }}
          >
            {pending ? messages.auth.pleaseWait : t.accept}
          </Button>
          {failure && <Alert>{failure}</Alert>}
        </>
      }
    />
  );
}
