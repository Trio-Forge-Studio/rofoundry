import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import type { AdminOverview } from "@/admin";
import {
  LicenseBadge,
  LoadFailed,
  Loading,
  PageHeader,
  Panel,
  RowsPending,
  card,
  textAction,
} from "@/components/admin/parts";
import { SignupsChart } from "@/components/admin/SignupsChart";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { day } from "@/day";
import { useLocaleParams, useMessages } from "@/i18n";
import { money } from "@/price";
import { cn } from "@/lib/utils";
import { adminOverviewQuery } from "@/queries";

export const Route = createFileRoute("/{-$locale}/_auth/admin/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(adminOverviewQuery),
  component: Overview,
  pendingComponent: OverviewPending,
});

function Stat({ label, value, detail }: { label: string; value: ReactNode; detail: ReactNode }) {
  return (
    <div className={cn(card, "grid content-start gap-1 p-5")}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="font-display text-[2rem]/[1.15] font-semibold tracking-tight tabular-nums">
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function OverviewPending() {
  const t = useMessages().admin.overview;
  const stat = (
    <div className={cn(card, "grid content-start gap-2.5 p-5")}>
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-8 w-16" />
      <Skeleton className="h-3 w-28" />
    </div>
  );
  return (
    <Loading>
      <PageHeader title={t.title} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stat}
        {stat}
        {stat}
        {stat}
      </div>
      <Panel title={t.signups}>
        <div className="grid gap-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t.recentUsers}>
          <RowsPending rows={5} flush={false} />
        </Panel>
        <Panel title={t.recentSales}>
          <RowsPending rows={5} flush={false} />
        </Panel>
      </div>
    </Loading>
  );
}

function Overview() {
  const { data: overview } = useSuspenseQuery(adminOverviewQuery);
  const t = useMessages().admin.overview;
  return (
    <>
      <PageHeader title={t.title} />
      {typeof overview === "number" ? <LoadFailed /> : <Dashboard overview={overview} />}
    </>
  );
}

function Dashboard({ overview }: { overview: AdminOverview }) {
  const messages = useMessages();
  const t = messages.admin.overview;
  const params = useLocaleParams();
  const { accounts, licenses, revenue, machines, invites } = overview;
  const [main, ...other] = revenue;
  const sales = revenue.reduce((sum, row) => sum + row.count, 0);
  const viewAll = (to: string) => (
    <Link className={textAction} to={to} params={params}>
      {t.viewAll}
    </Link>
  );
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t.accounts} value={accounts.total} detail={t.newThisWeek(accounts.week)} />
        <Stat
          label={t.licenses}
          value={licenses.purchased + licenses.granted}
          detail={
            <>
              {t.split(licenses.purchased, licenses.granted)}
              <br />
              {t.pendingInvites(invites.pending)}
            </>
          }
        />
        <Stat
          label={t.revenue}
          value={main ? money(messages.tag, main.amount, main.currency) : "–"}
          detail={
            main
              ? [
                  t.sales(sales),
                  ...other.map((row) => money(messages.tag, row.amount, row.currency)),
                ].join(" · ")
              : t.noRevenue
          }
        />
        <Stat
          label={t.machines}
          value={machines.total}
          detail={t.activeThisWeek(machines.active)}
        />
      </div>
      <Panel title={t.signups}>
        <SignupsChart days={overview.signups} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t.recentUsers} actions={viewAll("/{-$locale}/admin/users")}>
          {overview.recentUsers.length === 0 && <p className="text-muted-foreground">{t.empty}</p>}
          <ul>
            {overview.recentUsers.map((user) => (
              <li
                key={user.id}
                className="flex items-center justify-between gap-3 border-t border-white/8 py-3 first:border-t-0 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <Link
                    className="block truncate font-medium hover:text-primary"
                    to="/{-$locale}/admin/users/$userId"
                    params={{ ...params, userId: user.id }}
                  >
                    {user.name}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {user.email} · {day(messages.tag, user.joinedAt)}
                  </p>
                </div>
                <LicenseBadge license={user.license} />
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t.recentSales} actions={viewAll("/{-$locale}/admin/sales")}>
          {overview.recentSales.length === 0 && <p className="text-muted-foreground">{t.empty}</p>}
          <ul>
            {overview.recentSales.map((sale) => (
              <li
                key={sale.id}
                className="flex items-center justify-between gap-3 border-t border-white/8 py-3 first:border-t-0 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <Link
                    className="block truncate font-medium hover:text-primary"
                    to="/{-$locale}/admin/users/$userId"
                    params={{ ...params, userId: sale.userId }}
                  >
                    {sale.name}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {sale.email} · {day(messages.tag, sale.at)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {sale.status === "revoked" && (
                    <Badge tone="danger">{messages.admin.sales.status.revoked}</Badge>
                  )}
                  <span className="font-medium tabular-nums">
                    {sale.amount !== null && sale.currency
                      ? money(messages.tag, sale.amount, sale.currency)
                      : "–"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
