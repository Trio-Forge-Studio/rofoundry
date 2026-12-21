import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { DownloadIcon, LoaderCircleIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { auth, errorMessage } from "@/auth";
import { useLocalePath, useMessages } from "@/i18n";
import { Alert, AuthForm, Name, Password } from "@/AuthForm";
import { AccountHeader } from "@/components/AccountHeader";
import { Eyebrow } from "@/components/Eyebrow";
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

const card = "rounded-xl border border-white/8 bg-secondary p-5 md:p-6";
const cardTitle = "mb-3 font-display text-[1.3rem] font-semibold tracking-tight";
const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "text-sm font-medium text-primary hover:text-foreground",
);

function AccountPending() {
  const t = useMessages().common;
  const block = (rows: number) => (
    <section className={cn(card, "grid gap-3")}>
      <Skeleton className="mb-1 h-6 w-28" />
      {Array.from({ length: rows }, (_, index) => (
        <span
          key={index}
          className="grid gap-1.5 border-t border-white/8 pt-3 first-of-type:border-t-0"
        >
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-4 w-40 max-w-full" />
        </span>
      ))}
    </section>
  );
  return (
    <>
      <AccountHeader />
      <main
        role="status"
        className="mx-auto grid max-w-[50rem] gap-4 px-5 pt-[clamp(2rem,7svh,4rem)] pb-16"
      >
        <span className="sr-only">{t.loading}</span>
        <div className="mb-4 grid gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-11 w-64 max-w-full" />
          <Skeleton className="h-5 w-52 max-w-full" />
        </div>
        <Skeleton className="h-44 rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          {block(2)}
          {block(2)}
        </div>
        {block(2)}
      </main>
    </>
  );
}

function Account() {
  const { session } = Route.useRouteContext();
  const devices = useDevices();
  const { name, email } = session.user;
  const t = useMessages().account;
  const localePath = useLocalePath();
  const admin = isAdmin(session);
  return (
    <>
      <AccountHeader>
        {admin && (
          <a className={cn(textAction, "text-muted-foreground")} href={localePath("/admin")}>
            {t.admin}
          </a>
        )}
        <SignOut />
      </AccountHeader>
      <main className="mx-auto grid max-w-[50rem] gap-4 px-5 pt-[clamp(2rem,7svh,4rem)] pb-16 wrap-anywhere">
        <header className="mb-4 grid gap-2">
          <Eyebrow>{t.eyebrow}</Eyebrow>
          <h1 className="text-[length:clamp(2.2rem,6vw,3rem)] tracking-tight">{name}</h1>
          <p className="text-base text-muted-foreground">{email}</p>
        </header>
        <License />
        <div className="grid gap-4 md:grid-cols-2">
          <Profile name={name} email={email} />
          <Security devices={devices.list?.length} failed={devices.failed} />
        </div>
        <Devices current={session.session.id} {...devices} />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 text-sm text-muted-foreground">
          <span>{t.deleteHint}</span>
          <Button variant="link" size="inline" className="text-sm text-destructive" disabled>
            {t.deleteAccount}
          </Button>
        </div>
      </main>
    </>
  );
}

function SignOut() {
  const t = useMessages().account;
  const localePath = useLocalePath();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Button
      variant="secondary"
      className={cn(
        "min-h-9 rounded-md border px-3.5 py-1.5 text-sm",
        failed && "border-destructive text-destructive",
      )}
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
    </Button>
  );
}

function Row({ label, value, action }: { label: string; value: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-white/8 py-3 first-of-type:border-t-0 first-of-type:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate text-[0.95rem]">{value}</p>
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
    <section className={card}>
      <h2 className={cardTitle}>{t.profile.title}</h2>
      {editing ? (
        <div className="grid gap-2">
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
        action={<span className="text-xs text-muted-foreground">{t.profile.verified}</span>}
      />
    </section>
  );
}

function Security({ devices, failed }: { devices: number | undefined; failed: boolean }) {
  const t = useMessages().account;
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <section className={card}>
      <h2 className={cardTitle}>{t.security.title}</h2>
      {editing ? (
        <div className="grid gap-2">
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
      ) : (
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
      )}
      <Row
        label={t.security.signedInOn}
        value={
          devices !== undefined ? (
            t.security.devices(devices)
          ) : failed ? (
            "–"
          ) : (
            <Skeleton className="mt-1 h-4 w-24" />
          )
        }
        action={
          <a className={textAction} href="#devices">
            {t.security.manage}
          </a>
        }
      />
    </section>
  );
}

function License() {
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
  const waiting = polling(data?.owned);

  let title: ReactNode;
  let body: ReactNode = null;
  let actions: ReactNode = null;
  if (status === "failed") {
    title = t.yours;
    body = <Alert focus={false}>{connectionError}</Alert>;
  } else if (waiting) {
    title = t.thanks;
    body = (
      <p className="flex items-center gap-2 text-base text-muted-foreground" role="status">
        <LoaderCircleIcon className="size-4 motion-safe:animate-spin" aria-hidden="true" />
        {t.confirming}
      </p>
    );
  } else if (status.owned) {
    const license = status.license;
    title = t.owned;
    body = (
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-[0.95rem]">
        <Fact label={t.status}>
          <span className="mr-2 inline-block size-[7px] rounded-full bg-[#79d6ac] shadow-[0_0_0_3px_#79d6ac2a]" />
          {t.active}
        </Fact>
        {license && (
          <Fact label={license.granted ? t.granted : t.purchased}>
            {day(messages.tag, license.purchasedAt)}
          </Fact>
        )}
        {license?.amount != null && license.currency && (
          <Fact label={t.paid}>{money(messages.tag, license.amount, license.currency)}</Fact>
        )}
      </dl>
    );
    actions = (
      <>
        <a className={cn(buttonVariants(), "min-h-12 rounded-[0.6rem]")} href={installerUrl}>
          <DownloadIcon aria-hidden="true" />
          {t.download}
        </a>
        {license?.receiptUrl && (
          <a
            className={cn(textAction, "font-normal text-muted-foreground underline")}
            href={license.receiptUrl}
            target="_blank"
            rel="noreferrer"
          >
            {t.receipt}
          </a>
        )}
      </>
    );
  } else if (status.open) {
    title = t.lifetime;
    body = (
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-[0.95rem]">
        <Fact label={t.price}>{money(messages.tag, lifetimePrice, "EUR")}</Fact>
        <Fact label={t.taxes}>{t.included}</Fact>
      </dl>
    );
    actions = <Buy />;
  } else {
    title = t.lifetime;
    body = <p className="text-base text-muted-foreground">{t.salesOpenAtLaunch}</p>;
    actions = (
      <a className={textAction} href={localePath("/") + "#license"}>
        {t.seeLicense}
      </a>
    );
  }

  return (
    <section
      className={cn(
        "relative isolate grid items-end gap-6 overflow-hidden rounded-xl border border-primary/40 bg-secondary p-6 md:grid-cols-[1fr_auto] md:p-7",
        "before:absolute before:inset-0 before:-z-1 before:bg-[radial-gradient(120%_140%_at_100%_0%,rgb(255_138_76/0.18),transparent_55%)]",
        "after:absolute after:inset-0 after:-z-1 after:bg-[repeating-linear-gradient(135deg,transparent_0_22px,rgb(255_255_255/0.025)_22px_23px)]",
      )}
      aria-labelledby="license-title"
    >
      <div className="grid gap-4">
        <h2 id="license-title" className="text-[length:clamp(1.7rem,4.5vw,2.1rem)]/[1.1]">
          {title}
        </h2>
        {body}
      </div>
      {actions && (
        <div className="grid justify-items-start gap-2 md:justify-items-end">{actions}</div>
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex items-center">{children}</dd>
    </div>
  );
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
        className="min-h-12 rounded-[0.6rem]"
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
function useDevices() {
  const queryClient = useQueryClient();
  const { data: list, isError: failed } = useQuery(devicesQuery);
  const reload = () => queryClient.invalidateQueries({ queryKey: devicesQuery.queryKey });
  return { list, failed, reload };
}

function Devices({
  current,
  list,
  failed,
  reload,
}: { current: string } & ReturnType<typeof useDevices>) {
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
    await reload();
    setBusy(undefined);
  };
  const sorted = list?.toSorted(
    (a, b) =>
      Number(b.id === current) - Number(a.id === current) ||
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  return (
    <section id="devices" className={cn(card, "scroll-mt-6")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={cn(cardTitle, "mb-0")}>{t.title}</h2>
        <Button
          variant="secondary"
          className="min-h-9 rounded-md border bg-transparent px-3.5 py-1.5 text-sm font-medium"
          disabled={!sorted || sorted.length < 2 || !!busy}
          aria-busy={busy === "others"}
          onClick={() => void revoke("others", () => auth.revokeOtherSessions())}
        >
          {t.signOutOthers}
        </Button>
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
        <div role="status" className="mt-3">
          <span className="sr-only">{t.loading}</span>
          {[0, 1].map((index) => (
            <div
              key={index}
              className="grid grid-cols-[2.25rem_1fr] items-center gap-3 border-t border-white/8 py-3 last:pb-0"
            >
              <Skeleton className="size-9 rounded-lg" />
              <span className="grid gap-1.5">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-48 max-w-full" />
              </span>
            </div>
          ))}
        </div>
      )}
      <ul className="mt-3">
        {sorted?.map((device) => {
          const { name, version, icon: Icon, app } = describe(device.userAgent, t);
          const here = device.id === current;
          return (
            <li
              key={device.id}
              className="grid grid-cols-[2.25rem_1fr_auto] items-center gap-3 border-t border-white/8 py-3 last:pb-0"
            >
              <span
                className={cn(
                  "grid size-9 place-items-center rounded-lg",
                  app ? "bg-primary/12 text-primary" : "bg-white/5 text-muted-foreground",
                )}
              >
                <Icon className="size-[1.1rem]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[0.95rem]/[1.3] font-medium">{name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[
                    version,
                    here ? t.activeNow : lastActive(new Date(device.updatedAt), messages.tag, t),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {here ? (
                <span className="rounded-full border border-primary/40 px-2.5 py-0.5 text-xs text-primary">
                  {t.thisBrowser}
                </span>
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
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
