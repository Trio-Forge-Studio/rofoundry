import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { DownloadIcon, LoaderCircleIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { auth, errorMessage } from "@/auth";
import { useLocalePath, useMessages } from "@/i18n";
import { Alert, AuthForm, Name, Password } from "@/AuthForm";
import { Split } from "@/components/Split";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { day } from "@/day";
import { describe, lastActive } from "@/devices";
import { isAdmin } from "@/session";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { lifetimePrice, money } from "@/price";
import { installerUrl, startPurchase } from "@/purchase";
import { devicesQuery, purchaseQuery, sessionQuery } from "@/queries";

export const Route = createFileRoute("/{-$locale}/_auth/account")({
  validateSearch: (search: Record<string, unknown>): { purchase?: string | undefined } => ({
    purchase: typeof search.purchase === "string" ? search.purchase : undefined,
  }),
  beforeLoad: ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
    return { session: context.session };
  },
  loader: ({ context }) => {
    // Hovering a link to this page starts the device list too. The server never reads it.
    if (typeof window !== "undefined") void context.queryClient.prefetchQuery(devicesQuery);
    return context.queryClient.ensureQueryData(purchaseQuery);
  },
  component: Account,
  pendingComponent: AccountPending,
});

const sectionTitle = "flex min-h-11 items-center text-[1.7rem]";
const note = "shrink-0 text-[0.94rem] text-muted-foreground";
const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "shrink-0 text-[0.94rem] font-bold text-primary hover:underline",
);

function AccountPending() {
  const t = useMessages();
  const section = (title: string, rows: number) => (
    <section>
      <h2 className={sectionTitle}>{title}</h2>
      <RowsPending rows={rows} />
    </section>
  );
  return (
    <Split width="account" lead={<Skeleton className="h-5 w-64 max-w-full" />}>
      <div role="status" className="grid gap-13">
        <span className="sr-only">{t.common.loading}</span>
        {section(t.account.profile.title, 3)}
        {section(t.account.devices.title, 2)}
      </div>
    </Split>
  );
}

function RowsPending({ rows }: { rows: number }) {
  return Array.from({ length: rows }, (_, index) => (
    <div key={index} className="grid min-h-17 content-center gap-2 border-b">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-3.5 w-44 max-w-full" />
    </div>
  ));
}

function Account() {
  const { session } = Route.useRouteContext();
  const { name, email } = session.user;
  const t = useMessages().account;
  const localePath = useLocalePath();
  return (
    <Split width="account" {...useLicense()}>
      <div className="grid gap-13">
        <section>
          <h2 className={sectionTitle}>{t.profile.title}</h2>
          <Profile name={name} email={email} />
          <Security />
        </section>
        <Devices current={session.session.id} />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-7">
        <SignOut />
        {isAdmin(session) && (
          <a className={textAction} href={localePath("/admin")}>
            {t.admin}
          </a>
        )}
        <Button
          variant="link"
          size="inline"
          className="ml-auto text-[0.94rem] text-muted-foreground"
          disabled
        >
          {t.deleteAccount}
        </Button>
      </div>
    </Split>
  );
}

function SignOut() {
  const t = useMessages().account;
  const localePath = useLocalePath();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className={textAction}
      disabled={pending}
      aria-busy={pending}
      onClick={async () => {
        setPending(true);
        const result = await auth.signOut().catch(() => ({ error: true }));
        // A full load renders the home page on the server, signed out.
        if (!result.error) return location.replace(localePath("/"));
        setPending(false);
        setFailed(true);
      }}
    >
      {failed ? t.signOutFailed : t.signOut}
    </button>
  );
}

/** One line of a section: a name over its value, and what can be done about it. */
function Row({ label, value, action }: { label: string; value: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-17 items-center justify-between gap-5 border-b py-2">
      <div className="min-w-0">
        <p className="font-bold">{label}</p>
        <p className="truncate text-[0.92rem] text-muted-foreground">{value}</p>
      </div>
      {action}
    </div>
  );
}

function Profile({ name, email }: { name: string; email: string }) {
  const t = useMessages().account;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  return (
    <>
      {editing ? (
        <div className="grid gap-2 border-b pt-5 pb-3">
          <AuthForm
            defaultValues={{ name }}
            submit={t.profile.saveName}
            action={async (value) => {
              const { error } = await auth.updateUser({ name: value.name.trim() });
              if (!error) {
                setEditing(false);
                // The page reads the name from the session, which the root route reads again.
                await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
                await router.invalidate();
              }
              return error;
            }}
          >
            {(Field) => <Field name="name">{(field) => <Name field={field} />}</Field>}
          </AuthForm>
          <Button
            variant="link"
            size="inline"
            className="text-sm text-muted-foreground"
            onClick={() => setEditing(false)}
          >
            {t.cancel}
          </Button>
        </div>
      ) : (
        <Row
          label={t.profile.name}
          value={name}
          action={
            <button type="button" className={textAction} onClick={() => setEditing(true)}>
              {t.profile.edit}
            </button>
          }
        />
      )}
      <Row
        label={t.profile.email}
        value={email}
        action={<span className={note}>{t.profile.verified}</span>}
      />
    </>
  );
}

function Security() {
  const t = useMessages().account;
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  if (editing)
    return (
      <div className="grid gap-2 border-b pt-5 pb-3">
        <AuthForm
          defaultValues={{ currentPassword: "", password: "", revoke: true }}
          submit={t.security.changePassword}
          action={async ({ currentPassword, password, revoke }) => {
            const { error } = await auth.changePassword({
              currentPassword,
              newPassword: password,
              revokeOtherSessions: revoke,
            });
            if (!error) {
              setChanged(true);
              setEditing(false);
            }
            return error;
          }}
        >
          {(Field) => (
            <>
              <Field name="currentPassword">
                {(field) => <Password field={field} label={t.security.currentPassword} />}
              </Field>
              <Field name="password">
                {(field) => <Password field={field} label={t.security.newPassword} />}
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
                    {t.security.signOutOthers}
                  </Label>
                )}
              </Field>
            </>
          )}
        </AuthForm>
        <Button
          variant="link"
          size="inline"
          className="text-sm text-muted-foreground"
          onClick={() => setEditing(false)}
        >
          {t.cancel}
        </Button>
      </div>
    );
  return (
    <Row
      label={t.security.password}
      value={changed ? <span role="status">{t.security.passwordChanged}</span> : "••••••••••"}
      action={
        <button
          type="button"
          className={textAction}
          onClick={() => {
            setChanged(false);
            setEditing(true);
          }}
        >
          {t.security.change}
        </button>
      }
    />
  );
}

/** What the violet side says about the license, and the one thing to do about it. */
function useLicense(): { title: string; lead?: ReactNode; action?: ReactNode } {
  const messages = useMessages();
  const { connectionError } = messages.common;
  const t = messages.account.license;
  const localePath = useLocalePath();
  // Stripe confirms a payment by webhook, a few seconds after the buyer returns here. Until the
  // license shows, the page asks again every 2 seconds, 20 times at most.
  const confirming = Route.useSearch().purchase === "complete";
  const queryClient = useQueryClient();
  const reads = () => queryClient.getQueryState(purchaseQuery.queryKey)?.dataUpdateCount ?? 0;
  const [firstRead] = useState(reads);
  const polling = (owned: boolean | undefined) => confirming && !owned && reads() - firstRead < 20;
  const { data } = useSuspenseQuery({
    ...purchaseQuery,
    refetchInterval: (query) => (polling(query.state.data?.owned) ? 2000 : false),
  });
  const status = data ?? "failed";

  if (status === "failed") return { title: t.yours, lead: <p role="alert">{connectionError}</p> };
  if (polling(status.owned))
    return {
      title: t.thanks,
      lead: (
        <p className="flex items-center gap-2" role="status">
          <LoaderCircleIcon className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          {t.confirming}
        </p>
      ),
    };
  if (status.owned) {
    const { license } = status;
    return {
      title: t.owned,
      lead: license && (
        <p>
          {(license.granted ? t.granted : t.purchased)(day(messages.tag, license.purchasedAt))}{" "}
          {license.receiptUrl && (
            <a href={license.receiptUrl} target="_blank" rel="noreferrer">
              {t.receipt}
            </a>
          )}
        </p>
      ),
      action: (
        <a className={cn(buttonVariants(), "key-big")} href={installerUrl}>
          <DownloadIcon aria-hidden="true" />
          {t.download}
        </a>
      ),
    };
  }
  if (status.open)
    return {
      title: t.lifetime,
      lead: <p>{t.price(money(messages.tag, lifetimePrice, "EUR"))}</p>,
      action: <Buy />,
    };
  return {
    title: t.lifetime,
    lead: (
      <p>
        {t.salesOpenAtLaunch} <a href={localePath("/") + "#license"}>{t.seeLicense}</a>
      </p>
    ),
  };
}

function Buy() {
  const messages = useMessages();
  const { connectionError } = messages.common;
  const t = messages.account.license;
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string>();
  return (
    <>
      <Button
        className="key-big"
        disabled={pending}
        aria-busy={pending}
        onClick={async () => {
          setPending(true);
          setMessage(undefined);
          const result = await startPurchase().catch(() => ({ status: 0 }));
          if ("url" in result) return location.assign(result.url);
          setMessage(
            result.status === 0
              ? connectionError
              : result.status === 409
                ? t.alreadyOwned
                : result.status === 503
                  ? t.salesClosed
                  : t.checkoutFailed,
          );
          setPending(false);
        }}
      >
        {pending ? t.pleaseWait : t.buy}
      </Button>
      {message && <Alert>{message}</Alert>}
    </>
  );
}

// The list loads in the browser after the page shows. A failed read keeps the list it had.
function Devices({ current }: { current: string }) {
  const queryClient = useQueryClient();
  const { data: list, isError: failed } = useQuery(devicesQuery);
  const messages = useMessages();
  const { connectionError } = messages.common;
  const t = messages.account.devices;
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const revoke = async (
    key: string,
    call: () => Promise<{
      error: { code?: string | undefined; message?: string | undefined } | null;
    }>,
  ) => {
    setBusy(key);
    setMessage(undefined);
    const { error } = await call().catch(() => ({ error: { message: connectionError } }));
    if (error) setMessage(errorMessage(error, messages));
    await queryClient.invalidateQueries({ queryKey: devicesQuery.queryKey });
    setBusy(undefined);
  };
  const sorted = list?.toSorted(
    (a, b) =>
      Number(b.id === current) - Number(a.id === current) ||
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  return (
    <section id="devices" className="scroll-mt-6">
      <div className="flex flex-wrap items-center justify-between gap-x-5">
        <h2 className={sectionTitle}>{t.title}</h2>
        {sorted && sorted.length > 1 && (
          <button
            type="button"
            className={textAction}
            disabled={!!busy}
            aria-busy={busy === "others"}
            onClick={() => void revoke("others", () => auth.revokeOtherSessions())}
          >
            {t.signOutOthers}
          </button>
        )}
      </div>
      {message && (
        <div className="mt-4">
          <Alert>{message}</Alert>
        </div>
      )}
      {failed && !sorted && (
        <div className="mt-4">
          <Alert focus={false}>{connectionError}</Alert>
        </div>
      )}
      {!sorted && !failed && (
        <div role="status">
          <span className="sr-only">{t.loading}</span>
          <RowsPending rows={2} />
        </div>
      )}
      <ul>
        {sorted?.map((device) => {
          const { name, version } = describe(device.userAgent, t);
          const here = device.id === current;
          return (
            <li key={device.id}>
              <Row
                label={name}
                value={[
                  version,
                  here ? t.activeNow : lastActive(new Date(device.updatedAt), messages.tag, t),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                action={
                  here ? (
                    <span className={note}>{t.thisBrowser}</span>
                  ) : (
                    <button
                      type="button"
                      className={textAction}
                      disabled={!!busy}
                      aria-busy={busy === device.token}
                      aria-label={t.signOutDevice(name)}
                      onClick={() =>
                        void revoke(device.token, () => auth.revokeSession({ token: device.token }))
                      }
                    >
                      {t.signOut}
                    </button>
                  )
                }
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
