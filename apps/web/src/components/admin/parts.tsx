import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Alert } from "@/AuthForm";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocaleParams, useLocalePath, useMessages } from "@/i18n";
import type { License } from "@/admin";
import { cn } from "@/lib/utils";
import { adminKey } from "@/queries";

export const textAction = cn(
  buttonVariants({ variant: "link", size: "inline" }),
  "text-[0.94rem] font-bold text-primary hover:underline",
);

const navItem =
  "flex min-h-10 items-center rounded-[0.55rem] px-3 font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground data-[status=active]:bg-foreground data-[status=active]:text-background";

/** The dashboard frame: a violet rail on wide screens, a band with scrolling tabs on phones. */
export function AdminShell({ children }: { children: ReactNode }) {
  const { admin, site } = useMessages();
  const t = admin.nav;
  const params = useLocaleParams();
  const path = useLocalePath();
  const items = [
    { to: "/{-$locale}/admin", label: t.overview, exact: true },
    { to: "/{-$locale}/admin/users", label: t.users },
    { to: "/{-$locale}/admin/invitations", label: t.invitations },
    { to: "/{-$locale}/admin/sales", label: t.sales },
  ];
  return (
    <div className="min-h-svh bg-card md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside
        data-theme="violet"
        className="flex flex-col bg-background px-3 pt-4 pb-3 text-foreground md:sticky md:top-0 md:h-svh md:px-4 md:pt-7 md:pb-5"
      >
        <div className="flex items-center justify-between gap-3 px-3 pb-3 md:pb-7">
          <a className="flex min-h-11 items-center" href={path("/")} aria-label={site.home}>
            <Logo />
          </a>
          <LanguageSwitcher className="text-sm md:hidden" compact />
        </div>
        <nav aria-label={t.label} className="flex gap-1 overflow-x-auto md:flex-col">
          {items.map(({ to, label, exact = false }) => (
            <Link
              key={to}
              to={to}
              params={params}
              activeOptions={{ exact, includeSearch: false }}
              className={navItem}
            >
              {label}
            </Link>
          ))}
          <a className={cn(navItem, "md:hidden")} href={path("/account")}>
            {t.account}
          </a>
        </nav>
        <div className="mt-auto hidden justify-items-start md:grid">
          <LanguageSwitcher className="px-3 text-muted-foreground" />
          <a className={navItem} href={path("/account")}>
            {t.account}
          </a>
        </div>
      </aside>
      <main id="main" className="min-w-0 px-6 pt-8 pb-16 md:px-11 md:pt-14 md:pb-20">
        <div className="mx-auto grid max-w-[62.5rem] gap-11">{children}</div>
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
        <div className="grid min-w-0 gap-3">
          <h1 className="text-[length:clamp(2.6rem,5vw,3.4rem)] wrap-anywhere">{title}</h1>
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
      className="flex w-fit items-center gap-1.5 text-[0.94rem] font-bold text-primary hover:underline"
    >
      <ArrowLeftIcon className="size-4" aria-hidden="true" />
      {children}
    </Link>
  );
}

/** A section of a page, with what can be done about all of it beside the title. */
export function Panel({
  title,
  actions,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      {title && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-5">
          <h2 className="text-[1.7rem]">{title}</h2>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** One line of a list. */
export const row = "flex min-h-17 items-center justify-between gap-5 border-b py-2";

export function LicenseBadge({ license }: { license: License }) {
  const t = useMessages().admin.license;
  if (license === "purchased") return <Badge tone="primary">{t.purchased}</Badge>;
  if (license === "granted") return <Badge tone="primary">{t.granted}</Badge>;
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
    <div role="status" className="grid gap-11">
      <span className="sr-only">{t.loading}</span>
      {children}
    </div>
  );
}

/** Grey rows in place of a table or a list. */
export function RowsPending({ rows = 6 }: { rows?: number }) {
  return Array.from({ length: rows }, (_, index) => (
    <div key={index} className={row}>
      <div className="grid flex-1 gap-2">
        <Skeleton className="h-4 w-2/5 max-w-56" />
        <Skeleton className="h-3 w-3/5 max-w-72" />
      </div>
      <Skeleton className="h-4 w-16" />
    </div>
  ));
}

/** A list page while its data loads: its real title, then grey rows. */
export function ListPending({ title, total = true }: { title: ReactNode; total?: boolean }) {
  return (
    <Loading>
      <PageHeader
        title={title}
        detail={total ? <Skeleton className="mt-1 h-5 w-28" /> : undefined}
      />
      <div>
        <RowsPending />
      </div>
    </Loading>
  );
}

/** The previous answer, dimmed, while a new filter or page loads. */
export function Updating({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      aria-busy={active}
      className={cn("grid gap-11 motion-safe:transition-opacity", active && "opacity-60")}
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
    <div role="group" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className="min-h-10 rounded-[0.55rem] px-3 text-[0.94rem] font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground aria-pressed:bg-primary aria-pressed:text-white"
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
    <div className="flex flex-wrap items-center justify-between gap-3 pt-5 text-[0.94rem] text-muted-foreground">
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
}: {
  label: string;
  confirm: string;
  cancel: string;
  onConfirm: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking)
    return (
      <button
        type="button"
        className={cn(textAction, "text-destructive")}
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
