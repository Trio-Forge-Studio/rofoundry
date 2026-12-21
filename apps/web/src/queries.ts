import {
  QueryClient,
  queryOptions,
  type EnsureQueryDataOptions,
  type Query,
  type QueryKey,
} from "@tanstack/react-query";

import {
  getAdminInvites,
  getAdminOverview,
  getAdminSales,
  getAdminUser,
  getAdminUsers,
} from "@/admin";
import type { LicenseFilter } from "@/admin";
import { auth } from "@/auth";
import { getInvite } from "@/invites";
import { getPurchaseStatus } from "@/purchase";
import { getSession } from "@/session";

// A read that failed resolves to a status number or to null, not to an error, so the page can
// draw it. Such an answer goes stale at once: the next visit asks again.
const failed = (data: unknown) => data === null || typeof data === "number";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: (query: Query) => (failed(query.state.data) ? 0 : 30_000),
        refetchOnWindowFocus: false,
      },
    },
  });
}

// null means signed out, which is an answer, so it keeps the default lifetime.
/**
 * The loader of a page whose search changes in place, by a filter or a page number. Opening the
 * page waits for its data, so the server renders it whole. A search change does not wait: the
 * page keeps its previous answer on screen while the next one loads.
 */
export function loadInPlace<T, K extends QueryKey>(
  queryClient: QueryClient,
  options: EnsureQueryDataOptions<T, Error, T, K>,
  cause: "preload" | "enter" | "stay",
) {
  if (cause === "stay") return void queryClient.prefetchQuery(options);
  return queryClient.ensureQueryData(options);
}

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: () => getSession(),
  staleTime: 30_000,
});

export const purchaseQuery = queryOptions({
  queryKey: ["purchase"],
  queryFn: () => getPurchaseStatus(),
});

// The fields of a Better Auth session that the device list reads.
export interface Device {
  id: string;
  token: string;
  userAgent?: string | null | undefined;
  updatedAt: Date | string;
}

// Each session carries its token, which signs it out. The list is read in the browser only, so
// the tokens never go into a page the server renders. A failed read throws, so the page keeps
// the list it had and says the read failed.
export const devicesQuery = queryOptions({
  queryKey: ["devices"],
  queryFn: async (): Promise<Device[]> => {
    const { data } = await auth.listSessions().catch(() => ({ data: null }));
    if (!data) throw new Error("The device list could not be read.");
    return data;
  },
  retry: false,
});

export const inviteQuery = (token: string) =>
  queryOptions({
    queryKey: ["invite", token],
    queryFn: () => (token ? getInvite({ data: token }) : 404),
  });

// Every admin read starts with "admin": an admin action invalidates them all, since one change
// to an account shows on the overview, the lists and the account's own page.
export const adminKey = ["admin"] as const;

export const adminOverviewQuery = queryOptions({
  queryKey: [...adminKey, "overview"],
  queryFn: () => getAdminOverview(),
});

export const adminUsersQuery = (search: { q: string; license: LicenseFilter; page: number }) =>
  queryOptions({
    queryKey: [...adminKey, "users", search],
    queryFn: () => getAdminUsers({ data: search }),
  });

export const adminUserQuery = (id: string) =>
  queryOptions({
    queryKey: [...adminKey, "user", id],
    queryFn: () => getAdminUser({ data: id }),
  });

export const adminInvitesQuery = (state: string) =>
  queryOptions({
    queryKey: [...adminKey, "invites", state],
    queryFn: () => getAdminInvites({ data: state }),
  });

export const adminSalesQuery = (page: number) =>
  queryOptions({
    queryKey: [...adminKey, "sales", page],
    queryFn: () => getAdminSales({ data: page }),
  });
