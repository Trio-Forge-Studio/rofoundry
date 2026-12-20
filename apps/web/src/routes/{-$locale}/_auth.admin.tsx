import {
  createFileRoute,
  notFound,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Alert, AuthForm, Email } from "@/AuthForm";
import { AccountHeader } from "@/components/AccountHeader";
import { Eyebrow } from "@/components/Eyebrow";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { day } from "@/day";
import { localeOfParam, messagesFor, useLocalePath, useMessages, type Messages } from "@/i18n";
import { getAdminOverview, revokeInvite, sendInvite, type AdminOverview } from "@/invites";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/{-$locale}/_auth/admin")({
  validateSearch: (search: Record<string, unknown>): { q?: string | undefined } => ({
    q: typeof search.q === "string" && search.q ? search.q : undefined,
  }),
  beforeLoad: ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
  },
  loaderDeps: ({ search }) => ({ q: search.q ?? "" }),
  loader: async ({ deps }) => {
    const overview = await getAdminOverview({ data: deps.q });
    // The page does not exist for an account that is not an admin.
    if (overview === 403) throw notFound();
    return overview;
  },
  head: ({ params }) => ({
    meta: [{ title: messagesFor(localeOfParam(params.locale)).admin.title }],
  }),
  component: Admin,
});

const card = "rounded-xl border border-white/8 bg-secondary p-5 md:p-6";
const cardTitle = "mb-3 font-display text-[1.3rem] font-semibold tracking-tight";
const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "text-sm font-medium text-primary hover:text-foreground",
);
const row =
  "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/8 py-3 first:border-t-0 first:pt-0 last:pb-0";

type Send = (email: string) => Promise<string | null>;

/** Sends a license by email, and resolves to the line the page shows or to null on success. */
function useSend(onSent: (line: string) => void): Send {
  const messages = useMessages();
  const t = messages.admin.send;
  const router = useRouter();
  return async (email) => {
    const { status, kind } = await sendInvite(email);
    if (status === 201) {
      onSent(kind === "grant" ? t.sentGrant(email) : t.sentInvite(email));
      await router.invalidate();
      return null;
    }
    if (status === 0) return messages.common.connectionError;
    if (status === 400) return t.invalid;
    if (status === 409) return t.owned;
    if (status === 502) return messages.common.emailDeliveryFailed;
    return messages.common.unknownError;
  };
}

function Admin() {
  const overview = Route.useLoaderData();
  const messages = useMessages();
  const t = messages.admin;
  const localePath = useLocalePath();
  const [line, setLine] = useState<string>();
  const send = useSend(setLine);
  return (
    <>
      <AccountHeader label={t.title}>
        <a className={cn(textAction, "text-muted-foreground")} href={localePath("/account")}>
          {t.account}
        </a>
      </AccountHeader>
      <main className="mx-auto grid max-w-[50rem] gap-4 px-5 pt-[clamp(2rem,7svh,4rem)] pb-16 wrap-anywhere">
        <header className="mb-4 grid gap-2">
          <Eyebrow>{t.eyebrow}</Eyebrow>
          <h1 className="text-[length:clamp(2.2rem,6vw,3rem)] tracking-tight">{t.heading}</h1>
        </header>
        <section className={card}>
          <h2 className={cardTitle}>{t.send.title}</h2>
          <AuthForm
            defaultValues={{ email: "" }}
            submit={t.send.submit}
            action={async ({ email }) => {
              setLine(undefined);
              const failure = await send(email.trim());
              return failure ? { message: failure } : null;
            }}
          >
            {(Field) => <Field name="email">{(field) => <Email field={field} />}</Field>}
          </AuthForm>
          {line && (
            <p role="status" className="mt-4 text-[#79d6ac]">
              {line}
            </p>
          )}
        </section>
        {typeof overview === "number" ? (
          <Alert focus={false}>{messages.common.connectionError}</Alert>
        ) : (
          <>
            <Invites invites={overview.invites} send={send} />
            <Accounts overview={overview} send={send} />
          </>
        )}
      </main>
    </>
  );
}

function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "primary" }) {
  return (
    <span
      className={cn(
        "rounded-full border px-2.5 py-0.5 text-xs whitespace-nowrap",
        tone === "primary"
          ? "border-primary/40 text-primary"
          : "border-white/12 text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** A button that runs `act` and shows its failure under the list. */
function useAction() {
  const [busy, setBusy] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const run = async (key: string, act: () => Promise<string | null>) => {
    setBusy(key);
    setFailure(undefined);
    setFailure((await act()) ?? undefined);
    setBusy(undefined);
  };
  return { busy, failure, run };
}

function Invites({ invites, send }: { invites: AdminOverview["invites"]; send: Send }) {
  const messages = useMessages();
  const t = messages.admin.invites;
  const router = useRouter();
  const { busy, failure, run } = useAction();
  const revoke = async (id: string) => {
    const status = await revokeInvite(id);
    await router.invalidate();
    return status === 204 || status === 409
      ? null
      : status === 0
        ? messages.common.connectionError
        : messages.common.unknownError;
  };
  return (
    <section className={card}>
      <h2 className={cardTitle}>{t.title}</h2>
      {failure && (
        <div className="mb-3">
          <Alert>{failure}</Alert>
        </div>
      )}
      {invites.length === 0 && <p className="text-base text-muted-foreground">{t.empty}</p>}
      <ul>
        {invites.map((invite) => (
          <li key={invite.id} className={row}>
            <div className="min-w-0">
              <p className="truncate text-[0.95rem]">{invite.email}</p>
              <p className="text-xs text-muted-foreground">
                {[
                  t[invite.kind],
                  invite.acceptedAt
                    ? t.accepted(day(messages.tag, invite.acceptedAt))
                    : t.sent(day(messages.tag, invite.sentAt)),
                ].join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Badge tone={invite.state === "accepted" ? "primary" : "muted"}>
                {t.states[invite.state]}
              </Badge>
              {invite.state === "pending" && (
                <button
                  type="button"
                  className={textAction}
                  disabled={!!busy}
                  aria-busy={busy === invite.id}
                  aria-label={t.revokeLabel(invite.email)}
                  onClick={() => void run(invite.id, () => revoke(invite.id))}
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
                  onClick={() => void run(invite.id, () => send(invite.email))}
                >
                  {t.resend}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function licenseBadge(user: AdminOverview["users"][number], t: Messages["admin"]["users"]) {
  if (user.license === "purchased") return <Badge tone="primary">{t.purchased}</Badge>;
  if (user.license === "granted") return <Badge tone="primary">{t.granted}</Badge>;
  return null;
}

function Accounts({ overview, send }: { overview: AdminOverview; send: Send }) {
  const messages = useMessages();
  const t = messages.admin.users;
  const navigate = useNavigate({ from: Route.fullPath });
  const { q = "" } = Route.useSearch();
  const [query, setQuery] = useState(q);
  const { busy, failure, run } = useAction();
  const pending = new Set(
    overview.invites.filter((invite) => invite.state === "pending").map((invite) => invite.email),
  );
  return (
    <section className={card}>
      <h2 className={cardTitle}>{t.title}</h2>
      <form
        role="search"
        className="mb-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void navigate({ search: { q: query.trim() || undefined } });
        }}
      >
        <Input
          type="search"
          aria-label={t.search}
          placeholder={t.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button type="submit" variant="secondary" className="shrink-0" aria-label={t.submit}>
          <SearchIcon aria-hidden="true" />
        </Button>
      </form>
      {failure && (
        <div className="mb-3">
          <Alert>{failure}</Alert>
        </div>
      )}
      {overview.users.length === 0 && <p className="text-base text-muted-foreground">{t.empty}</p>}
      <ul>
        {overview.users.map((user) => (
          <li key={user.id} className={row}>
            <div className="min-w-0">
              <p className="truncate text-[0.95rem]">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {user.email} · {t.joined(day(messages.tag, user.joinedAt))}
              </p>
            </div>
            {licenseBadge(user, t) ??
              (pending.has(user.email) ? (
                <Badge>{t.pending}</Badge>
              ) : (
                <button
                  type="button"
                  className={textAction}
                  disabled={!!busy}
                  aria-busy={busy === user.id}
                  aria-label={t.sendLicenseLabel(user.email)}
                  onClick={() => void run(user.id, () => send(user.email))}
                >
                  {t.sendLicense}
                </button>
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
