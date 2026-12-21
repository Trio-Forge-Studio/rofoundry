import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  LayoutDashboardIcon,
  MailIcon,
  ReceiptIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Alert } from "@/AuthForm";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocaleParams, useLocalePath, useMessages } from "@/i18n";
import type { License } from "@/admin";
import { cn } from "@/lib/utils";
import { adminKey } from "@/queries";

export const card = "rounded-xl border border-white/8 bg-secondary";
export const cardTitle = "font-display text-[1.15rem] font-semibold tracking-tight";
export const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "text-sm font-medium text-primary hover:text-foreground",
);

const navItem =
  "flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium whitespace-nowrap text-muted-foreground motion-safe:transition-colors hover:bg-white/5 hover:text-foreground data-[status=active]:bg-white/[0.07] data-[status=active]:text-foreground [&[data-status=active]_svg]:text-primary";

/** The dashboard frame: a sidebar on wide screens, a bar with scrolling tabs on phones. */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useMessages().admin.nav;
  const params = useLocaleParams();
  const path = useLocalePath();
  const items: { to: string; label: string; icon: LucideIcon; exact?: boolean }[] = [
    { to: "/{-$locale}/admin", label: t.overview, icon: LayoutDashboardIcon, exact: true },
    { to: "/{-$locale}/admin/users", label: t.users, icon: UsersIcon },
    { to: "/{-$locale}/admin/invitations", label: t.invitations, icon: MailIcon },
    { to: "/{-$locale}/admin/sales", label: t.sales, icon: ReceiptIcon },
  ];
  return (
    <div className="min-h-svh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="sticky top-0 z-10 flex flex-col border-b border-white/8 bg-background md:h-svh md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-3 px-5 pt-3 md:px-6 md:pt-7 md:pb-6">
          <a className="flex min-h-11 items-center gap-2.5" href={path("/")}>
            <img
              className="w-28 md:w-32"
              src="/horizontal-dark.svg"
              width="536"
              height="100"
              alt="Rofoundry"
            />
            <Badge tone="primary">{t.label}</Badge>
          </a>
          <div className="flex items-center gap-3 md:hidden">
            <LanguageSwitcher className="min-h-11 text-sm text-muted-foreground" compact />
            <a className={cn(textAction, "text-muted-foreground")} href={path("/account")}>
              {t.account}
            </a>
          </div>
        </div>
        <nav
          aria-label={t.label}
          className="flex gap-1 overflow-x-auto px-3 pb-2 md:flex-col md:px-3 md:pb-0"
        >
          {items.map(({ to, label, icon: Icon, exact }) => (
            <Link
              key={to}
              to={to}
              params={params}
              activeOptions={{ exact: exact ?? false, includeSearch: false }}
              className={navItem}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto hidden gap-1 border-t border-white/8 p-3 md:grid">
          <a className={navItem} href={path("/account")}>
            {t.account}
          </a>
          <a className={navItem} href={path("/")}>
            {t.site}
          </a>
          <LanguageSwitcher className="min-h-10 px-3 text-sm text-muted-foreground" />
        </div>
      </aside>
      <main className="min-w-0 px-5 pt-8 pb-16 md:px-10 md:pt-10">
        <div className="mx-auto grid max-w-6xl gap-6">{children}</div>
      </main>
    </div>
  );
}

export function PageHeader({
  title,
  detail,
  actions,
  back,
}: {
  title: ReactNode;
  detail?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="grid gap-3">
      {back}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid min-w-0 gap-1">
          <h1 className="text-[length:clamp(1.8rem,4vw,2.4rem)]/[1.1] tracking-tight wrap-anywhere">
            {title}
          </h1>
          {detail && <div className="text-base text-muted-foreground">{detail}</div>}
        </div>
        {actions}
      </div>
    </header>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  const params = useLocaleParams();
  return (
    <Link
      to={to}
      params={params}
      className="flex w-fit items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" aria-hidden="true" />
      {children}
    </Link>
  );
}

/** A section with a title row. `flush` drops the body padding, for a table. */
export function Panel({
  title,
  actions,
  children,
  flush = false,
  className,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={cn(card, "min-w-0", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          {title && <h2 className={cardTitle}>{title}</h2>}
          {actions}
        </div>
      )}
      <div className={flush ? "pt-3 pb-1" : "p-5 pt-4"}>{children}</div>
    </section>
  );
}

export function LicenseBadge({ license }: { license: License }) {
  const t = useMessages().admin.license;
  if (license === "purchased") return <Badge tone="primary">{t.purchased}</Badge>;
  if (license === "granted") return <Badge tone="success">{t.granted}</Badge>;
  return <Badge>{t.none}</Badge>;
}

/**
 * Reads the admin pages again after a change. The page on screen waits for its new data; the
 * others refetch when they open.
 */
export function useRefreshAdmin() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: adminKey });
}

/** The page's answer when the Worker refused or could not be reached. */
export function LoadFailed() {
  const t = useMessages().admin;
  const refresh = useRefreshAdmin();
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid justify-items-start gap-3">
      <Alert focus={false}>{t.failed}</Alert>
      <Button
        variant="secondary"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          await refresh();
          setBusy(false);
        }}
      >
        {t.retry}
      </Button>
    </div>
  );
}

/** Says to screen readers that the page is loading, while grey blocks stand in for it. */
export function Loading({ children }: { children: ReactNode }) {
  const t = useMessages().common;
  return (
    <div role="status" className="grid gap-6">
      <span className="sr-only">{t.loading}</span>
      {children}
    </div>
  );
}

/** Grey rows in place of a table, or of a list in a panel. */
export function RowsPending({ rows = 6, flush = true }: { rows?: number; flush?: boolean }) {
  return (
    <div className={cn("grid", flush && "px-5")}>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex items-center justify-between gap-4 border-t border-white/8 py-3 first:border-t-0 first:pt-1 last:pb-3"
        >
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-2/5 max-w-56" />
            <Skeleton className="h-3 w-3/5 max-w-72" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** A list page while its data loads: its real title, then grey rows. */
export function ListPending({ title, total = true }: { title: ReactNode; total?: boolean }) {
  return (
    <Loading>
      <PageHeader
        title={title}
        detail={total ? <Skeleton className="mt-1 h-5 w-28" /> : undefined}
      />
      <Panel flush>
        <RowsPending />
      </Panel>
    </Loading>
  );
}

/** The previous answer, dimmed, while a new filter or page loads. */
export function Updating({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      aria-busy={active}
      className={cn("grid gap-6 motion-safe:transition-opacity", active && "opacity-60")}
    >
      {children}
    </div>
  );
}

/** Choices that each set one search parameter. The current one is pressed. */
export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg border border-white/8 bg-secondary p-1"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className="min-h-8 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground aria-pressed:bg-white/[0.08] aria-pressed:text-foreground"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const t = useMessages().admin;
  if (total <= pageSize && page === 1) return null;
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-3 pb-4 text-sm text-muted-foreground">
      <span>{t.range(from, to, total)}</span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ArrowLeftIcon aria-hidden="true" />
          {t.previous}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={to >= total}
          onClick={() => onPage(page + 1)}
        >
          {t.next}
          <ArrowRightIcon aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

/** A destructive action that asks once more before it runs. */
export function ConfirmButton({
  label,
  confirm,
  cancel,
  onConfirm,
  ariaLabel,
}: {
  label: string;
  confirm: string;
  cancel: string;
  onConfirm: () => Promise<void>;
  ariaLabel?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking)
    return (
      <button
        type="button"
        className={cn(textAction, "text-destructive")}
        aria-label={ariaLabel}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  return (
    <span className="flex items-center gap-3">
      <button
        type="button"
        className={cn(textAction, "text-destructive")}
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          await onConfirm();
          setBusy(false);
          setAsking(false);
        }}
      >
        {confirm}
      </button>
      <button
        type="button"
        className={cn(textAction, "text-muted-foreground")}
        onClick={() => setAsking(false)}
      >
        {cancel}
      </button>
    </span>
  );
}
