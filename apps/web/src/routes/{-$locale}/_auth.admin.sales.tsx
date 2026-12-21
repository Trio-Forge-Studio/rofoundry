import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";

import {
  ListPending,
  LoadFailed,
  PageHeader,
  Pagination,
  Panel,
  RowsPending,
  Updating,
  textAction,
} from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { day } from "@/day";
import { useLocaleParams, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { money } from "@/price";
import { adminSalesQuery, loadInPlace } from "@/queries";

export const Route = createFileRoute("/{-$locale}/_auth/admin/sales")({
  validateSearch: (search: Record<string, unknown>): { page?: number | undefined } => ({
    page: typeof search.page === "number" && search.page > 1 ? Math.floor(search.page) : undefined,
  }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: ({ context, deps, cause }) =>
    loadInPlace(context.queryClient, adminSalesQuery(deps.page), cause),
  component: Sales,
  pendingComponent: SalesPending,
});

function SalesPending() {
  return <ListPending title={useMessages().admin.sales.title} />;
}

function Sales() {
  const { data: result, isPlaceholderData } = useQuery({
    ...adminSalesQuery(Route.useLoaderDeps().page),
    placeholderData: keepPreviousData,
  });
  const messages = useMessages();
  const t = messages.admin.sales;
  const params = useLocaleParams();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <>
      <PageHeader
        title={t.title}
        detail={typeof result === "object" ? t.total(result.total) : undefined}
      />
      {result === undefined ? (
        <Panel flush>
          <RowsPending />
        </Panel>
      ) : typeof result === "number" ? (
        <LoadFailed />
      ) : (
        <Updating active={isPlaceholderData}>
          <Panel flush>
            {result.sales.length === 0 ? (
              <p className="px-5 py-4 text-muted-foreground">{t.empty}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.columns.date}</TableHead>
                    <TableHead>{t.columns.account}</TableHead>
                    <TableHead className="text-right">{t.columns.amount}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t.columns.status}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t.receipt}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.sales.map((sale) => (
                    <TableRow key={sale.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {day(messages.tag, sale.at)}
                      </TableCell>
                      <TableCell className="max-w-[16rem]">
                        <Link
                          className="block truncate font-medium hover:text-primary"
                          to="/{-$locale}/admin/users/$userId"
                          params={{ ...params, userId: sale.userId }}
                        >
                          {sale.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">{sale.email}</p>
                      </TableCell>
                      <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">
                        {sale.amount !== null && sale.currency
                          ? money(messages.tag, sale.amount, sale.currency)
                          : "–"}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <Badge tone={sale.status === "active" ? "success" : "danger"}>
                          {t.status[sale.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {sale.receiptUrl && (
                          <a
                            className={cn(textAction, "text-muted-foreground")}
                            href={sale.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t.receipt}
                          </a>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <Pagination
              page={result.page}
              pageSize={result.pageSize}
              total={result.total}
              onPage={(page) => void navigate({ search: { page: page > 1 ? page : undefined } })}
            />
          </Panel>
        </Updating>
      )}
    </>
  );
}
