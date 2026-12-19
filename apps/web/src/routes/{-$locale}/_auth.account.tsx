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
import { useMessages } from "@/i18n";
import { Alert, AuthForm, Name, Password } from "@/AuthForm";
import { AccountHeader } from "@/components/AccountHeader";
import { Eyebrow } from "@/components/Eyebrow";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { getPurchaseStatus, installerUrl, startPurchase, type PurchaseStatus } from "@/purchase";

export const Route = createFileRoute("/{-$locale}/_auth/account")({
  validateSearch: (search: Record<string, unknown>): { purchase?: string | undefined } => ({
    purchase: typeof search.purchase === "string" ? search.purchase : undefined,
  }),
  beforeLoad: ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
    return { user: context.session.user, sessionId: context.session.id };
  },
  loader: () => getPurchaseStatus(),
  component: Account,
});

const card = "rounded-xl border border-white/8 bg-secondary p-5 md:p-6";
const cardTitle = "mb-3 font-display text-[1.3rem] font-semibold tracking-tight";
const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "text-sm font-medium text-primary hover:text-foreground",
);

function Account() {
  const { user, sessionId } = Route.useRouteContext();
  const { name, email } = user;
  const devices = useDevices();
  return (
    <>
      <AccountHeader>
        <SignOut />
      </AccountHeader>
      <main className="mx-auto grid max-w-[50rem] gap-4 px-5 pt-[clamp(2rem,7svh,4rem)] pb-16 wrap-anywhere">
        <header className="mb-4 grid gap-2">
          <Eyebrow>Account</Eyebrow>
          <h1 className="text-[length:clamp(2.2rem,6vw,3rem)] tracking-tight">{name}</h1>
          <p className="text-base text-muted-foreground">{email}</p>
        </header>
        <License />
        <div className="grid gap-4 md:grid-cols-2">
          <Profile name={name} email={email} />
          <Security devices={devices.list?.length} />
        </div>
        <Devices current={sessionId} {...devices} />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 text-sm text-muted-foreground">
          <span>Delete your account and its license</span>
          <Button variant="link" size="inline" className="text-sm text-destructive" disabled>
            Delete account
          </Button>
        </div>
      </main>
    </>
  );
}

function SignOut() {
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
        if (!result.error) return location.replace("/");
        setPending(false);
        setFailed(true);
      }}
    >
      {failed ? "Sign out failed. Retry" : "Sign out"}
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
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  return (
    <section className={card}>
      <h2 className={cardTitle}>Profile</h2>
      {editing ? (
        <div className="grid gap-2">
          <AuthForm
            defaultValues={{ name }}
            submit="Save name"
            action={async (value) => {
              const { error } = await auth.updateUser({ name: value.name.trim() });
              if (!error) {
                await router.invalidate();
                setEditing(false);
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
            Cancel
          </Button>
        </div>
      ) : (
        <Row
          label="Name"
          value={name}
          action={
            <button type="button" className={textAction} onClick={() => setEditing(true)}>
              Edit
            </button>
          }
        />
      )}
      <Row
        label="Email"
        value={email}
        action={<span className="text-xs text-muted-foreground">Verified</span>}
      />
    </section>
  );
}

function Security({ devices }: { devices: number | undefined }) {
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <section className={card}>
      <h2 className={cardTitle}>Security</h2>
      {editing ? (
        <div className="grid gap-2">
          <AuthForm
            defaultValues={{ currentPassword: "", password: "", revoke: true }}
            submit="Change password"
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
          <Button
            variant="link"
            size="inline"
            className="text-sm text-muted-foreground"
            onClick={() => setEditing(false)}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <Row
          label="Password"
          value={changed ? <span role="status">Password changed.</span> : "••••••••••"}
          action={
            <button
              type="button"
              className={textAction}
              onClick={() => {
                setChanged(false);
                setEditing(true);
              }}
            >
              Change
            </button>
          }
        />
      )}
      <Row
        label="Signed in on"
        value={devices === undefined ? "…" : devices === 1 ? "1 device" : `${devices} devices`}
        action={
          <a className={textAction} href="#devices">
            Manage
          </a>
        }
      />
    </section>
  );
}

const day = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount / 100);
}

function License() {
  const { connectionError } = useMessages().common;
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

  let title: ReactNode;
  let body: ReactNode = null;
  let actions: ReactNode = null;
  if (waiting) {
    title = "Thanks!";
    body = (
      <p className="flex items-center gap-2 text-base text-muted-foreground" role="status">
        <LoaderCircleIcon className="size-4 motion-safe:animate-spin" aria-hidden="true" />
        Confirming your payment…
      </p>
    );
  } else if (!status) {
    title = "Your license";
    body = <Alert focus={false}>{connectionError}</Alert>;
  } else if (status.owned) {
    const license = status.license;
    title = "Rofoundry is yours.";
    body = (
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-[0.95rem]">
        <Fact label="Status">
          <span className="mr-2 inline-block size-[7px] rounded-full bg-[#79d6ac] shadow-[0_0_0_3px_#79d6ac2a]" />
          Active
        </Fact>
        {license && <Fact label="Purchased">{day.format(new Date(license.purchasedAt))}</Fact>}
        {license?.amount != null && license.currency && (
          <Fact label="Paid">{money(license.amount, license.currency)}</Fact>
        )}
      </dl>
    );
    actions = (
      <>
        <a className={cn(buttonVariants(), "min-h-12 rounded-[0.6rem]")} href={installerUrl}>
          <DownloadIcon aria-hidden="true" />
          Download for Windows
        </a>
        {license?.receiptUrl && (
          <a
            className={cn(textAction, "font-normal text-muted-foreground underline")}
            href={license.receiptUrl}
            target="_blank"
            rel="noreferrer"
          >
            Receipt
          </a>
        )}
      </>
    );
  } else if (status.open) {
    title = "One lifetime license.";
    body = (
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-[0.95rem]">
        <Fact label="Price">€119.99 or US$129.99</Fact>
        <Fact label="Taxes">Included</Fact>
      </dl>
    );
    actions = <Buy />;
  } else {
    title = "One lifetime license.";
    body = <p className="text-base text-muted-foreground">Sales open at launch.</p>;
    actions = (
      <a className={textAction} href="/#license">
        See the Rofoundry license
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
  const { connectionError } = useMessages().common;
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
          const result = await startPurchase().catch(() => ({ message: connectionError }));
          if ("url" in result) return location.assign(result.url);
          setMessage(result.message);
          setPending(false);
        }}
      >
        {pending ? "Please wait…" : "Buy the lifetime license"}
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

function describe(userAgent: string | null | undefined): {
  name: string;
  version?: string;
  icon: LucideIcon;
  app?: boolean;
} {
  const agent = userAgent ?? "";
  const app = /^Rofoundry\/(\S+)/.exec(agent);
  if (app)
    return { name: "Rofoundry desktop", version: "v" + app[1], icon: MonitorIcon, app: true };
  // Earlier desktop builds sent the default user agent of Node's fetch.
  if (agent === "node") return { name: "Rofoundry desktop", icon: MonitorIcon, app: true };
  const browser = browsers.find(([token]) => agent.includes(token))?.[1];
  const system = systems.find(([token]) => agent.includes(token))?.[1];
  const icon = /iPhone|Android.*Mobile/.test(agent) ? SmartphoneIcon : GlobeIcon;
  if (browser && system) return { name: `${browser} on ${system}`, icon };
  return { name: browser ?? system ?? "Unknown device", icon };
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const units = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
] as const;

function lastActive(date: Date) {
  const seconds = (date.getTime() - Date.now()) / 1000;
  const unit = units.find(([, size]) => -seconds >= size);
  if (!unit || (unit[0] === "minute" && seconds > -120)) return "Active now";
  return "Active " + relative.format(Math.round(seconds / unit[1]), unit[0]);
}

function Devices({
  current,
  list,
  failed,
  reload,
}: { current: string } & ReturnType<typeof useDevices>) {
  const messages = useMessages();
  const { connectionError } = messages.common;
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
        <h2 className={cn(cardTitle, "mb-0")}>Devices</h2>
        <Button
          variant="secondary"
          className="min-h-9 rounded-md border bg-transparent px-3.5 py-1.5 text-sm font-medium"
          disabled={!sorted || sorted.length < 2 || !!busy}
          aria-busy={busy === "others"}
          onClick={() => void revoke("others", () => auth.revokeOtherSessions())}
        >
          Sign out other devices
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
          Loading your devices…
        </p>
      )}
      <ul className="mt-3">
        {sorted?.map((device) => {
          const { name, version, icon: Icon, app } = describe(device.userAgent);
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
                  {[version, here ? "Active now" : lastActive(new Date(device.updatedAt))]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {here ? (
                <span className="rounded-full border border-primary/40 px-2.5 py-0.5 text-xs text-primary">
                  This browser
                </span>
              ) : (
                <button
                  type="button"
                  className={textAction}
                  disabled={!!busy}
                  aria-busy={busy === device.token}
                  aria-label={`Sign out ${name}`}
                  onClick={() =>
                    void revoke(device.token, () => auth.revokeSession({ token: device.token }))
                  }
                >
                  Sign out
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
