import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { auth } from "@/auth";
import { Alert } from "@/AuthForm";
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

const action = cn(buttonVariants(), "min-h-12 rounded-[0.6rem]");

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

  const page = (body: ReactNode, heading = t.heading) => (
    <>
      <h1>{heading}</h1>
      {body}
    </>
  );
  if (typeof invite === "number")
    return page(
      <Alert focus={false}>{invite === 404 ? t.invalid : messages.common.connectionError}</Alert>,
    );

  const mine = session?.user.email.toLowerCase() === invite.email;
  const account = (
    <a className={action} href={localePath("/account")}>
      {t.goToAccount} <ArrowRightIcon aria-hidden="true" />
    </a>
  );
  if (accepted || (invite.state === "accepted" && mine)) return page(account, t.accepted);
  if (invite.state === "accepted") return page(<Alert focus={false}>{t.taken}</Alert>);
  if (invite.state !== "pending") return page(<Alert focus={false}>{t.expired}</Alert>);

  const lead = <p>{t.forEmail(invite.email)}</p>;
  if (!session) {
    const next = localePath("/invite") + "?token=" + encodeURIComponent(token);
    return page(
      <>
        {lead}
        <Link
          className={action}
          to={invite.account ? "/{-$locale}/sign-in" : "/{-$locale}/sign-up"}
          params={localeParams}
          search={{ next, email: invite.email }}
        >
          {invite.account ? t.signIn : t.createAccount} <ArrowRightIcon aria-hidden="true" />
        </Link>
      </>,
    );
  }
  if (!mine) {
    return page(
      <>
        <Alert focus={false}>{t.wrongAccount(invite.email, session.user.email)}</Alert>
        <Button
          variant="secondary"
          className="min-h-12 rounded-[0.6rem]"
          onClick={async () => {
            await auth.signOut().catch(() => undefined);
            // The page reads the session from the route context, which the root route fills.
            await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
            await router.invalidate();
          }}
        >
          {t.signOut}
        </Button>
      </>,
    );
  }
  return page(
    <>
      {lead}
      <Button
        className="min-h-12 rounded-[0.6rem]"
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
    </>,
  );
}
