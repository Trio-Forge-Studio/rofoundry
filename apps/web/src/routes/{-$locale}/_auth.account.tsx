import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import {
  DownloadIcon,
  GlobeIcon,
  LoaderCircleIcon,
  MonitorIcon,
  SmartphoneIcon,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { auth, errorMessage } from "@/auth";
import { useLocalePath, useMessages, type Messages } from "@/i18n";
import { Alert, AuthForm, Name, Password } from "@/AuthForm";
import { AccountHeader } from "@/components/AccountHeader";
import { Eyebrow } from "@/components/Eyebrow";
import { Button, buttonVariants } from "@/components/ui/button";
import { day } from "@/day";
import { getAdminAccess } from "@/invites";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { lifetimePrice, money } from "@/price";
import { getPurchaseStatus, installerUrl, startPurchase, type PurchaseStatus } from "@/purchase";

export const Route = createFileRoute("/{-$locale}/_auth/account")({
  validateSearch: (search: Record<string, unknown>): { purchase?: string | undefined } => ({
    purchase: typeof search.purchase === "string" ? search.purchase : undefined,
  }),
  beforeLoad: ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
    return { session: context.session };
  },
  loader: async () => {
    const [status, admin] = await Promise.all([getPurchaseStatus(), getAdminAccess()]);
    return { status, admin };
  },
  component: Account,
});

const card = "rounded-xl border border-white/8 bg-secondary p-5 md:p-6";
const cardTitle = "mb-3 font-display text-[1.3rem] font-semibold tracking-tight";
const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "text-sm font-medium text-primary hover:text-foreground",
);

function Account() {
  const { session } = Route.useRouteContext();
  const devices = useDevices();
  const { name, email } = session.user;
  const t = useMessages().account;
  const localePath = useLocalePath();
  const { admin } = Route.useLoaderData();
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
          <Security devices={devices.list?.length} />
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

function Security({ devices }: { devices: number | undefined }) {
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
        value={devices === undefined ? "…" : t.security.devices(devices)}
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
  // Stripe confirms a payment by webhook, a few seconds after the buyer returns here.
  const confirming = Route.useSearch().purchase === "complete";
  const initial = Route.useLoaderData().status;
  const [status, setStatus] = useState<PurchaseStatus | "failed">(initial ?? "failed");
  const [waiting, setWaiting] = useState(confirming && !initial?.owned);
  useEffect(() => {
    if (!confirming || initial?.owned) return undefined;
    let stopped = false;
    let attempts = 0;
    const load = async () => {
      const next = (await getPurchaseStatus().catch(() => null)) ?? "failed";
      if (stopped) return;
      setStatus(next);
      const pending = (next === "failed" || !next.owned) && ++attempts < 20;
      setWaiting(pending);
      if (pending) setTimeout(load, 2000);
    };
    setTimeout(load, 2000);
    return () => {
      stopped = true;
    };
  }, [confirming, initial]);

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

// The fields of a Better Auth session that the device list reads.
interface Device {
  id: string;
  token: string;
  userAgent?: string | null | undefined;
  updatedAt: Date | string;
}

const loadDevices = async () => {
  const { data } = await auth.listSessions().catch(() => ({ data: null }));
  return data ?? null;
};

function useDevices() {
  const [list, setList] = useState<Device[]>();
  const [failed, setFailed] = useState(false);
  const apply = useCallback((data: Device[] | null) => {
    setFailed(!data);
    if (data) setList(data);
  }, []);
  useEffect(() => {
    let stopped = false;
    void loadDevices().then((data) => {
      if (!stopped) apply(data);
    });
    return () => {
      stopped = true;
    };
  }, [apply]);
  const reload = useCallback(async () => apply(await loadDevices()), [apply]);
  return { list, failed, reload };
}

const browsers = [
  ["Edg/", "Edge"],
  ["OPR/", "Opera"],
  ["Firefox/", "Firefox"],
  ["Chrome/", "Chrome"],
  ["Safari/", "Safari"],
] as const;
const systems = [
  ["iPhone", "iPhone"],
  ["iPad", "iPad"],
  ["Android", "Android"],
  ["Windows", "Windows"],
  ["Mac OS X", "macOS"],
  ["CrOS", "ChromeOS"],
  ["Linux", "Linux"],
] as const;

function describe(
  userAgent: string | null | undefined,
  t: Messages["account"]["devices"],
): {
  name: string;
  version?: string;
  icon: LucideIcon;
  app?: boolean;
} {
  const agent = userAgent ?? "";
  const app = /^Rofoundry\/(\S+)/.exec(agent);
  if (app) return { name: t.desktop, version: "v" + app[1], icon: MonitorIcon, app: true };
  // Earlier desktop builds sent the default user agent of Node's fetch.
  if (agent === "node") return { name: t.desktop, icon: MonitorIcon, app: true };
  const browser = browsers.find(([token]) => agent.includes(token))?.[1];
  const system = systems.find(([token]) => agent.includes(token))?.[1];
  const icon = /iPhone|Android.*Mobile/.test(agent) ? SmartphoneIcon : GlobeIcon;
  if (browser && system) return { name: t.browserOn(browser, system), icon };
  return { name: browser ?? system ?? t.unknown, icon };
}

const units = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
] as const;

function lastActive(date: Date, tag: string, t: Messages["account"]["devices"]) {
  const seconds = (date.getTime() - Date.now()) / 1000;
  const unit = units.find(([, size]) => -seconds >= size);
  if (!unit || (unit[0] === "minute" && seconds > -120)) return t.activeNow;
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  return t.active(relative.format(Math.round(seconds / unit[1]), unit[0]));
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
        <p className="mt-4 text-base text-muted-foreground" role="status">
          {t.loading}
        </p>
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
