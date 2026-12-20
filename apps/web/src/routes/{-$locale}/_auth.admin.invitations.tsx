import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { getAdminInvites, revokeInvite, sendInvite, type AdminInvite } from "@/admin";
import { Alert, AuthForm, Email } from "@/AuthForm";
import { LoadFailed, PageHeader, Panel, Segments, textAction } from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { day } from "@/day";
import { useLocaleParams, useMessages, type Messages } from "@/i18n";
import { inviteStates, type InviteState } from "@/invites";

export const Route = createFileRoute("/{-$locale}/_auth/admin/invitations")({
  validateSearch: (search: Record<string, unknown>): { state?: InviteState | undefined } => ({
    state: inviteStates.find((state) => state === search.state),
  }),
  loaderDeps: ({ search }) => ({ state: search.state ?? "" }),
  loader: ({ deps }) => getAdminInvites({ data: deps.state }),
  component: Invitations,
});

/** Sends a license by email. Resolves to the line to show and whether it reports a failure. */
function useSend() {
  const messages = useMessages();
  const t = messages.admin.invitations;
  const router = useRouter();
  return async (email: string) => {
    const { status, kind } = await sendInvite(email);
    if (status === 201) {
      await router.invalidate();
      return { ok: true, text: kind === "grant" ? t.sentGrant(email) : t.sentInvite(email) };
    }
    const failures: Record<number, string> = {
      0: messages.common.connectionError,
      400: t.invalid,
      409: t.owned,
      502: messages.common.emailDeliveryFailed,
    };
    return { ok: false, text: failures[status] ?? messages.common.unknownError };
  };
}

function Invitations() {
  const invites = Route.useLoaderData();
  const t = useMessages().admin.invitations;
  const { state } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const send = useSend();
  const [line, setLine] = useState<string>();
  type Filter = InviteState | "all";
  return (
    <>
      <PageHeader title={t.title} />
      <Panel title={t.send}>
        <div className="max-w-md">
          <AuthForm
            defaultValues={{ email: "" }}
            submit={t.submit}
            action={async ({ email }) => {
              setLine(undefined);
              const result = await send(email.trim());
              if (result.ok) setLine(result.text);
              return result.ok ? null : { message: result.text };
            }}
          >
            {(Field) => <Field name="email">{(field) => <Email field={field} />}</Field>}
          </AuthForm>
          {line && (
            <p role="status" className="mt-4 text-[#79d6ac]">
              {line}
            </p>
          )}
        </div>
      </Panel>
      <Segments<Filter>
        label={t.filter}
        options={(["all", ...inviteStates] as const).map((value) => ({
          value,
          label: t.filters[value],
        }))}
        value={state ?? "all"}
        onChange={(value) =>
          void navigate({ search: { state: value === "all" ? undefined : value } })
        }
      />
      {typeof invites === "number" ? (
        <LoadFailed />
      ) : (
        <InviteTable invites={invites} send={send} t={t} />
      )}
    </>
  );
}

function InviteTable({
  invites,
  send,
  t,
}: {
  invites: AdminInvite[];
  send: ReturnType<typeof useSend>;
  t: Messages["admin"]["invitations"];
}) {
  const messages = useMessages();
  const params = useLocaleParams();
  const router = useRouter();
  const [busy, setBusy] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const run = async (id: string, act: () => Promise<string | undefined>) => {
    setBusy(id);
    setFailure(undefined);
    setFailure(await act());
    setBusy(undefined);
  };
  return (
    <Panel flush>
      {failure && (
        <div className="px-5 pb-3">
          <Alert>{failure}</Alert>
        </div>
      )}
      {invites.length === 0 ? (
        <p className="px-5 py-4 text-muted-foreground">{t.empty}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.columns.email}</TableHead>
              <TableHead className="hidden md:table-cell">{t.columns.type}</TableHead>
              <TableHead>{t.columns.status}</TableHead>
              <TableHead className="hidden sm:table-cell">{t.columns.sent}</TableHead>
              <TableHead className="hidden lg:table-cell">{t.columns.accepted}</TableHead>
              <TableHead>
                <span className="sr-only">{t.revoke}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invites.map((invite) => (
              <TableRow key={invite.id}>
                <TableCell className="max-w-[16rem] truncate font-medium">
                  {invite.userId ? (
                    <Link
                      className="hover:text-primary"
                      to="/{-$locale}/admin/users/$userId"
                      params={{ ...params, userId: invite.userId }}
                    >
                      {invite.email}
                    </Link>
                  ) : (
                    invite.email
                  )}
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  {t.kind[invite.kind]}
                </TableCell>
                <TableCell>
                  <Badge tone={invite.state === "accepted" ? "success" : "neutral"}>
                    {t.states[invite.state]}
                  </Badge>
                </TableCell>
                <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                  {day(messages.tag, invite.sentAt)}
                </TableCell>
                <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                  {invite.acceptedAt ? day(messages.tag, invite.acceptedAt) : "–"}
                </TableCell>
                <TableCell className="text-right">
                  {invite.state === "pending" && (
                    <button
                      type="button"
                      className={textAction}
                      disabled={!!busy}
                      aria-busy={busy === invite.id}
                      aria-label={t.revokeLabel(invite.email)}
                      onClick={() =>
                        void run(invite.id, async () => {
                          const status = await revokeInvite(invite.id);
                          await router.invalidate();
                          return status === 204 || status === 409
                            ? undefined
                            : status === 0
                              ? messages.common.connectionError
                              : messages.common.unknownError;
                        })
                      }
                    >
                      {t.revoke}
                    </button>
                  )}
                  {(invite.state === "expired" || invite.state === "revoked") && (
                    <button
                      type="button"
                      className={textAction}
                      disabled={!!busy}
                      aria-busy={busy === invite.id}
                      aria-label={t.resendLabel(invite.email)}
                      onClick={() =>
                        void run(invite.id, async () => {
                          const result = await send(invite.email);
                          return result.ok ? undefined : result.text;
                        })
                      }
                    >
                      {t.resend}
                    </button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
