import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { SendIcon } from "lucide-react";
import { useState } from "react";

import {
  addNote,
  banUser,
  deleteNote,
  impersonate,
  revokeLicense,
  sendInvite,
  setAdmin,
  signOutEverywhere,
  unbanUser,
  type AdminUser,
} from "@/admin";
import { errorMessage } from "@/auth";
import { Alert } from "@/AuthForm";
import {
  BackLink,
  ConfirmButton,
  LicenseBadge,
  LoadFailed,
  Loading,
  PageHeader,
  Panel,
  RowsPending,
  textAction,
  useRefreshAdmin,
} from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { day } from "@/day";
import { describe, lastActive } from "@/devices";
import { useLocalePath, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { money } from "@/price";
import { adminUserQuery } from "@/queries";

export const Route = createFileRoute("/{-$locale}/_auth/admin/users/$userId")({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(adminUserQuery(params.userId)),
  component: UserPage,
  pendingComponent: UserPending,
});

const row =
  "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/8 py-3 first:border-t-0 first:pt-0 last:pb-0";

function UserPending() {
  const t = useMessages().admin.user;
  return (
    <Loading>
      <PageHeader
        back={<BackLink to="/{-$locale}/admin/users">{t.back}</BackLink>}
        title={<Skeleton className="h-9 w-56 max-w-full" />}
        detail={
          <div className="grid gap-2 pt-1">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-72 max-w-full" />
          </div>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-4">
          <Panel title={t.licenses}>
            <RowsPending rows={1} flush={false} />
          </Panel>
          <Panel title={t.devices}>
            <RowsPending rows={3} flush={false} />
          </Panel>
        </div>
        <div className="grid gap-4">
          <Panel title={t.access}>
            <RowsPending rows={2} flush={false} />
          </Panel>
          <Panel title={t.notes}>
            <Skeleton className="h-20 w-full" />
          </Panel>
        </div>
      </div>
    </Loading>
  );
}

function UserPage() {
  const { data: result } = useSuspenseQuery(adminUserQuery(Route.useParams().userId));
  const t = useMessages().admin.user;
  const back = <BackLink to="/{-$locale}/admin/users">{t.back}</BackLink>;
  if (result === 404)
    return (
      <>
        <PageHeader back={back} title={t.notFound} />
      </>
    );
  if (typeof result === "number")
    return (
      <>
        {back}
        <LoadFailed />
      </>
    );
  return <Profile detail={result} back={back} />;
}

function Profile({ detail, back }: { detail: AdminUser; back: React.ReactNode }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const { user } = detail;
  return (
    <>
      <PageHeader
        back={back}
        title={user.name}
        detail={
          <div className="grid gap-2">
            <span className="wrap-anywhere">{user.email}</span>
            <div className="flex flex-wrap items-center gap-2">
              <LicenseBadge license={user.license} />
              <Badge tone={user.verified ? "success" : "neutral"}>
                {user.verified ? t.verified : t.unverified}
              </Badge>
              {user.admin && <Badge tone="primary">{t.admin}</Badge>}
              {user.banned && <Badge tone="danger">{t.banned}</Badge>}
              <span className="text-sm">{t.joined(day(messages.tag, user.joinedAt))}</span>
            </div>
          </div>
        }
        actions={user.license === null ? <SendLicense email={user.email} /> : undefined}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-4">
          <Licenses licenses={detail.licenses} />
          <Devices sessions={detail.sessions} />
          <Invitations invites={detail.invites} />
        </div>
        <div className="grid gap-4 lg:sticky lg:top-6">
          <Access user={user} />
          <Notes userId={user.id} notes={detail.notes} />
        </div>
      </div>
    </>
  );
}

// The account actions of Better Auth's admin plugin. An admin cannot ban, demote or sign in as
// their own account.
function Access({ user }: { user: AdminUser["user"] }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const refresh = useRefreshAdmin();
  const localePath = useLocalePath();
  const self = Route.useRouteContext().session.user.id === user.id;
  const [busy, setBusy] = useState<string>();
  const [banning, setBanning] = useState(false);
  const [reason, setReason] = useState("");
  const [line, setLine] = useState<{ ok: boolean; text: string }>();
  const act = async (
    key: string,
    call: () => Promise<{
      code?: string | undefined;
      message?: string | undefined;
      status?: number | undefined;
    } | null>,
    done?: string,
  ) => {
    setBusy(key);
    setLine(undefined);
    const error = await call();
    setBusy(undefined);
    if (error) return setLine({ ok: false, text: errorMessage(error, messages) });
    if (done) setLine({ ok: true, text: done });
    await refresh();
  };
  const action = (key: string, label: string, run: () => void, danger = false) => (
    <Button
      key={key}
      variant="secondary"
      size="sm"
      className={cn("justify-start", danger && "text-destructive")}
      disabled={!!busy}
      aria-busy={busy === key}
      onClick={run}
    >
      {label}
    </Button>
  );
  return (
    <Panel title={t.access}>
      {user.banned && (
        <div className="mb-4 grid gap-1 rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-sm">
          <p className="font-medium text-destructive">{t.banned}</p>
          {user.banReason && <p>{t.banReason(user.banReason)}</p>}
          {user.banExpires && <p>{t.bannedUntil(day(messages.tag, user.banExpires))}</p>}
        </div>
      )}
      {banning ? (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void act("ban", () => banUser(user.id, reason.trim())).then(() => {
              setBanning(false);
              setReason("");
            });
          }}
        >
          <Input
            aria-label={t.banReasonLabel}
            placeholder={t.banReasonLabel}
            value={reason}
            maxLength={200}
            className="py-2 text-sm"
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              className="text-destructive"
              variant="secondary"
              disabled={!!busy}
              aria-busy={busy === "ban"}
            >
              {t.confirmBan}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setBanning(false)}>
              {t.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-2">
          {!self &&
            !user.admin &&
            !user.banned &&
            action(
              "impersonate",
              t.impersonate,
              () =>
                void act("impersonate", async () => {
                  const error = await impersonate(user.id);
                  // A full load renders the account page on the server as the account.
                  if (!error) location.assign(localePath("/account"));
                  return error;
                }),
            )}
          {action(
            "sessions",
            t.signOutEverywhere,
            () => void act("sessions", () => signOutEverywhere(user.id), t.signedOut),
          )}
          {!self &&
            action(
              user.admin ? "demote" : "promote",
              user.admin ? t.removeAdmin : t.makeAdmin,
              () => void act("role", () => setAdmin(user.id, !user.admin)),
            )}
          {!self &&
            (user.banned
              ? action("unban", t.unban, () => void act("unban", () => unbanUser(user.id)))
              : action("ban", t.ban, () => setBanning(true), true))}
        </div>
      )}
      {line &&
        (line.ok ? (
          <p role="status" className="mt-3 text-sm text-[#79d6ac]">
            {line.text}
          </p>
        ) : (
          <div className="mt-3">
            <Alert>{line.text}</Alert>
          </div>
        ))}
    </Panel>
  );
}

function SendLicense({ email }: { email: string }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const refresh = useRefreshAdmin();
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ ok: boolean; text: string }>();
  return (
    <div className="grid justify-items-end gap-2">
      <Button
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          const { status } = await sendInvite(email);
          setBusy(false);
          if (status === 201) {
            setLine({ ok: true, text: t.licenseSent });
            await refresh();
          } else {
            setLine({
              ok: false,
              text:
                status === 409
                  ? t.owned
                  : status === 502
                    ? messages.common.emailDeliveryFailed
                    : status === 0
                      ? messages.common.connectionError
                      : messages.common.unknownError,
            });
          }
        }}
      >
        <SendIcon aria-hidden="true" />
        {t.sendLicense}
      </Button>
      {line &&
        (line.ok ? (
          <p role="status" className="text-sm text-[#79d6ac]">
            {line.text}
          </p>
        ) : (
          <Alert>{line.text}</Alert>
        ))}
    </div>
  );
}

function Licenses({ licenses }: { licenses: AdminUser["licenses"] }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const refresh = useRefreshAdmin();
  const [failure, setFailure] = useState<string>();
  return (
    <Panel title={t.licenses}>
      {failure && (
        <div className="mb-3">
          <Alert>{failure}</Alert>
        </div>
      )}
      {licenses.length === 0 && <p className="text-muted-foreground">{t.noLicense}</p>}
      <ul>
        {licenses.map((license) => (
          <li key={license.id} className={row}>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t.source[license.source]}</span>
                <Badge tone={license.status === "active" ? "success" : "danger"}>
                  {t.status[license.status]}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {[
                  day(messages.tag, license.at),
                  license.amount !== null && license.currency
                    ? money(messages.tag, license.amount, license.currency)
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-4">
              {license.receiptUrl && (
                <a
                  className={cn(textAction, "text-muted-foreground")}
                  href={license.receiptUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.receipt}
                </a>
              )}
              {license.source === "granted" && license.status === "active" && (
                <ConfirmButton
                  label={t.revoke}
                  confirm={t.confirmRevoke}
                  cancel={t.cancel}
                  onConfirm={async () => {
                    setFailure(undefined);
                    const status = await revokeLicense(license.id);
                    if (status !== 204)
                      setFailure(
                        status === 0
                          ? messages.common.connectionError
                          : messages.common.unknownError,
                      );
                    await refresh();
                  }}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Devices({ sessions }: { sessions: AdminUser["sessions"] }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const devices = messages.account.devices;
  return (
    <Panel title={t.devices}>
      {sessions.length === 0 && <p className="text-muted-foreground">{t.noDevices}</p>}
      <ul>
        {sessions.map((session) => {
          const { name, version, icon: Icon, app } = describe(session.userAgent, devices);
          return (
            <li key={session.id} className={cn(row, "flex-nowrap")}>
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-lg",
                    app ? "bg-primary/12 text-primary" : "bg-white/5 text-muted-foreground",
                  )}
                >
                  <Icon className="size-[1.1rem]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-medium">{name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[
                      version,
                      lastActive(new Date(session.lastActiveAt), messages.tag, devices),
                      t.signedIn(day(messages.tag, session.signedInAt)),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {session.impersonated && <Badge>{t.adminSession}</Badge>}
                {session.machine && <Badge tone="primary">{t.seat}</Badge>}
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Invitations({ invites }: { invites: AdminUser["invites"] }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const labels = messages.admin.invitations;
  return (
    <Panel title={t.invitations}>
      {invites.length === 0 && <p className="text-muted-foreground">{t.noInvitations}</p>}
      <ul>
        {invites.map((invite) => (
          <li key={invite.id} className={row}>
            <div>
              <p className="font-medium">{labels.kind[invite.kind]}</p>
              <p className="text-xs text-muted-foreground">
                {invite.acceptedAt
                  ? `${labels.columns.accepted} ${day(messages.tag, invite.acceptedAt)}`
                  : `${labels.columns.sent} ${day(messages.tag, invite.sentAt)}`}
              </p>
            </div>
            <Badge tone={invite.state === "accepted" ? "success" : "neutral"}>
              {labels.states[invite.state]}
            </Badge>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Notes({ userId, notes }: { userId: string; notes: AdminUser["notes"] }) {
  const messages = useMessages();
  const t = messages.admin.user;
  const refresh = useRefreshAdmin();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const fail = (status: number) =>
    setFailure(status === 0 ? messages.common.connectionError : messages.common.unknownError);
  return (
    <Panel title={t.notes}>
      <form
        className="grid gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          setBusy(true);
          setFailure(undefined);
          const status = await addNote(userId, draft);
          setBusy(false);
          if (status !== 201) return fail(status);
          setDraft("");
          await refresh();
        }}
      >
        <textarea
          aria-label={t.notePlaceholder}
          placeholder={t.notePlaceholder}
          value={draft}
          maxLength={2000}
          rows={3}
          className="w-full resize-y rounded-md border border-input bg-muted px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:border-ring"
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          className="justify-self-end"
          disabled={busy || !draft.trim()}
          aria-busy={busy}
        >
          {t.addNote}
        </Button>
      </form>
      {failure && (
        <div className="mt-3">
          <Alert>{failure}</Alert>
        </div>
      )}
      {notes.length === 0 && <p className="mt-4 text-sm text-muted-foreground">{t.noNotes}</p>}
      <ul className="mt-4 grid gap-3">
        {notes.map((note) => (
          <li key={note.id} className="rounded-lg border border-white/8 p-3">
            <p className="text-sm whitespace-pre-wrap wrap-anywhere">{note.text}</p>
            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>{t.by(note.author ?? "—", day(messages.tag, note.at))}</span>
              <button
                type="button"
                className={cn(textAction, "text-xs text-muted-foreground hover:text-destructive")}
                aria-label={t.deleteNoteLabel(day(messages.tag, note.at))}
                onClick={async () => {
                  setFailure(undefined);
                  const status = await deleteNote(note.id);
                  if (status !== 204 && status !== 404) fail(status);
                  await refresh();
                }}
              >
                {t.deleteNote}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
