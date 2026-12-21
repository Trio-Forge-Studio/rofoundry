import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useState } from "react";

import { licenseFilters, type LicenseFilter } from "@/admin";
import {
  LicenseBadge,
  ListPending,
  LoadFailed,
  PageHeader,
  Pagination,
  Panel,
  RowsPending,
  Segments,
  Updating,
} from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { day } from "@/day";
import { lastActive } from "@/devices";
import { useLocaleParams, useMessages } from "@/i18n";
import { adminUsersQuery, loadInPlace } from "@/queries";

interface Search {
  q?: string | undefined;
  license?: LicenseFilter | undefined;
  page?: number | undefined;
}

export const Route = createFileRoute("/{-$locale}/_auth/admin/users/")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    q: typeof search.q === "string" && search.q ? search.q : undefined,
    license: licenseFilters.find((filter) => filter !== "all" && filter === search.license),
    page: typeof search.page === "number" && search.page > 1 ? Math.floor(search.page) : undefined,
  }),
  loaderDeps: ({ search }) => ({
    q: search.q ?? "",
    license: search.license ?? "all",
    page: search.page ?? 1,
  }),
  loader: ({ context, deps, cause }) =>
    loadInPlace(context.queryClient, adminUsersQuery(deps), cause),
  component: Users,
  pendingComponent: UsersPending,
});

function UsersPending() {
  return <ListPending title={useMessages().admin.users.title} />;
}

function Users() {
  const { data: result, isPlaceholderData } = useQuery({
    ...adminUsersQuery(Route.useLoaderDeps()),
    placeholderData: keepPreviousData,
  });
  const messages = useMessages();
  const t = messages.admin.users;
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const params = useLocaleParams();
  const [query, setQuery] = useState(search.q ?? "");
  const go = (next: Search) => void navigate({ search: (prev) => ({ ...prev, ...next }) });
  return (
    <>
      <PageHeader
        title={t.title}
        detail={typeof result === "object" ? t.total(result.total) : undefined}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form
          role="search"
          className="flex w-full max-w-sm gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            go({ q: query.trim() || undefined, page: undefined });
          }}
        >
          <Input
            type="search"
            aria-label={t.search}
            placeholder={t.searchPlaceholder}
            value={query}
            className="py-2"
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button type="submit" variant="secondary" size="sm" aria-label={t.search}>
            <SearchIcon aria-hidden="true" />
          </Button>
        </form>
        <Segments
          label={t.filter}
          options={licenseFilters.map((value) => ({ value, label: t.filters[value] }))}
          value={search.license ?? "all"}
          onChange={(license) =>
            go({ license: license === "all" ? undefined : license, page: undefined })
          }
        />
      </div>
      {result === undefined ? (
        <Panel flush>
          <RowsPending />
        </Panel>
      ) : typeof result === "number" ? (
        <LoadFailed />
      ) : (
        <Updating active={isPlaceholderData}>
          <Panel flush>
            {result.users.length === 0 ? (
              <p className="px-5 py-4 text-muted-foreground">{t.empty}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.columns.account}</TableHead>
                    <TableHead>{t.columns.license}</TableHead>
                    <TableHead className="hidden text-right md:table-cell">
                      {t.columns.machines}
                    </TableHead>
                    <TableHead className="hidden lg:table-cell">{t.columns.lastActive}</TableHead>
                    <TableHead className="hidden sm:table-cell">{t.columns.joined}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell className="max-w-[18rem]">
                        <div className="flex items-center gap-2">
                          <Link
                            className="truncate font-medium hover:text-primary"
                            to="/{-$locale}/admin/users/$userId"
                            params={{ ...params, userId: user.id }}
                          >
                            {user.name}
                          </Link>
                          {user.admin && <Badge tone="primary">{t.adminBadge}</Badge>}
                          {!user.verified && <Badge>{t.unverified}</Badge>}
                          {user.banned && <Badge tone="danger">{t.banned}</Badge>}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                      </TableCell>
                      <TableCell>
                        <LicenseBadge license={user.license} />
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums md:table-cell">
                        {user.machines}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                        {user.lastSeenAt
                          ? lastActive(new Date(user.lastSeenAt), messages.tag, {
                              ...messages.account.devices,
                              active: (when: string) => when,
                            })
                          : messages.admin.never}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                        {day(messages.tag, user.joinedAt)}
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
              onPage={(page) => go({ page: page > 1 ? page : undefined })}
            />
          </Panel>
        </Updating>
      )}
    </>
  );
}
