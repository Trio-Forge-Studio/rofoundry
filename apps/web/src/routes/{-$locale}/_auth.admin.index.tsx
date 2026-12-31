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
  row,
  textAction,
} from "@/components/admin/parts";
import { SignupsChart } from "@/components/admin/SignupsChart";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { day } from "@/day";
import { useLocaleParams, useMessages } from "@/i18n";
import { money } from "@/price";
import { adminOverviewQuery } from "@/queries";

export const Route = createFileRoute("/{-$locale}/_auth/admin/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(adminOverviewQuery),
  component: Overview,
  pendingComponent: OverviewPending,
});

const stats =
  "grid grid-cols-2 gap-x-6 gap-y-9 lg:grid-cols-[repeat(4,auto)] lg:justify-between lg:gap-x-7";

function Stat({ label, value, detail }: { label: string; value: ReactNode; detail: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-display text-[length:clamp(2.2rem,4vw,3.5rem)]/none font-extrabold tracking-[-0.035em] whitespace-nowrap text-primary">
        {value}
      </p>
      <p className="mt-2 font-bold lowercase">{label}</p>
      <p className="text-sm text-muted-foreground">{detail}</p>
    </div>
  );
}

function OverviewPending() {
  const t = useMessages().admin.overview;
  return (
    <Loading>
      <PageHeader title={t.title} />
      <div className={stats}>
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="grid content-start gap-2.5">
            <Skeleton className="h-13 w-28 max-w-full" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-3.5 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <Panel title={t.signups}>
        <div className="grid gap-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </Panel>
      <Panel title={t.recentUsers}>
        <RowsPending rows={5} />
      </Panel>
      <Panel title={t.recentSales}>
        <RowsPending rows={5} />
      </Panel>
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
  const sales = revenue.reduce((sum, each) => sum + each.count, 0);
  const viewAll = (to: string) => (
    <Link className={textAction} to={to} params={params}>
      {t.viewAll}
    </Link>
  );
  return (
    <>
      <div className={stats}>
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
                  ...other.map((each) => money(messages.tag, each.amount, each.currency)),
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
      <Panel title={t.recentUsers} actions={viewAll("/{-$locale}/admin/users")}>
        {overview.recentUsers.length === 0 && <p className="text-muted-foreground">{t.empty}</p>}
        <ul>
          {overview.recentUsers.map((user) => (
            <li key={user.id} className={row}>
              <div className="min-w-0">
                <Link
                  className="block truncate font-bold hover:text-primary"
                  to="/{-$locale}/admin/users/$userId"
                  params={{ ...params, userId: user.id }}
                >
                  {user.name}
                </Link>
                <p className="truncate text-[0.92rem] text-muted-foreground">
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
            <li key={sale.id} className={row}>
              <div className="min-w-0">
                <Link
                  className="block truncate font-bold hover:text-primary"
                  to="/{-$locale}/admin/users/$userId"
                  params={{ ...params, userId: sale.userId }}
                >
                  {sale.name}
                </Link>
                <p className="truncate text-[0.92rem] text-muted-foreground">
                  {sale.email} · {day(messages.tag, sale.at)}
                </p>
              </div>
              <div className="flex items-center gap-4">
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
    </>
  );
}
