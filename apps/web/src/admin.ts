import { createServerFn } from "@tanstack/react-start";

import { auth } from "@/auth";
import { postCloud } from "@/cloud";
import { readCloud } from "@/cloud.server";
import type { Messages } from "@/i18n";
import { inviteStates } from "@/invites";
import { count, countOrNull, list, oneOf, record, text, textOrNull } from "@/parse";

// Mirrors /v1/admin in apps/cloud/src/admin.ts. Each read resolves to a status number when the
// Worker refuses or cannot be reached.

const licenses = ["purchased", "granted"] as const;
export type License = (typeof licenses)[number] | null;
const license = (value: unknown): License => licenses.find((option) => option === value) ?? null;

export const licenseFilters = ["all", "licensed", "purchased", "granted", "none"] as const;
export type LicenseFilter = (typeof licenseFilters)[number];

const userSummary = (row: Record<string, unknown>) => ({
  id: text(row.id),
  name: text(row.name),
  email: text(row.email),
  joinedAt: text(row.joinedAt),
  license: license(row.license),
});

const sale = (row: Record<string, unknown>) => ({
  id: text(row.id),
  userId: text(row.userId),
  name: text(row.name),
  email: text(row.email),
  status: oneOf(["active", "revoked"], row.status, "active"),
  amount: countOrNull(row.amount),
  currency: textOrNull(row.currency),
  receiptUrl: textOrNull(row.receiptUrl),
  at: text(row.at),
});

const invite = (row: Record<string, unknown>) => ({
  id: text(row.id),
  email: text(row.email),
  kind: oneOf(["invite", "grant"], row.kind, "invite"),
  state: oneOf(inviteStates, row.state, "pending"),
  sentAt: text(row.sentAt),
  expiresAt: text(row.expiresAt),
  acceptedAt: textOrNull(row.acceptedAt),
  userId: textOrNull(row.userId),
});
export type AdminInvite = ReturnType<typeof invite>;

const page = (body: Record<string, unknown>) => ({
  total: count(body.total),
  page: count(body.page) || 1,
  pageSize: count(body.pageSize) || 25,
});

export const getAdminOverview = createServerFn({ method: "GET" }).handler(async () => {
  const body = await readCloud("/v1/admin/overview");
  if (typeof body === "number") return body;
  const accounts = record(body.accounts);
  const owned = record(body.licenses);
  const invites = record(body.invites);
  const machines = record(body.machines);
  return {
    accounts: {
      total: count(accounts.total),
      verified: count(accounts.verified),
      week: count(accounts.week),
      month: count(accounts.month),
    },
    licenses: { purchased: count(owned.purchased), granted: count(owned.granted) },
    revenue: list(body.revenue).map((row) => ({
      currency: text(row.currency),
      amount: count(row.amount),
      count: count(row.count),
    })),
    invites: { pending: count(invites.pending), accepted: count(invites.accepted) },
    machines: { total: count(machines.total), active: count(machines.active) },
    signups: list(body.signups).map((row) => ({ day: text(row.day), count: count(row.count) })),
    recentUsers: list(body.recentUsers).map(userSummary),
    recentSales: list(body.recentSales).map(sale),
  };
});
export type AdminOverview = Exclude<Awaited<ReturnType<typeof getAdminOverview>>, number>;

export const getAdminUsers = createServerFn({ method: "GET" })
  .validator((search: { q: string; license: LicenseFilter; page: number }) => search)
  .handler(async ({ data }) => {
    const query = new URLSearchParams({
      q: data.q,
      license: data.license,
      page: String(data.page),
    });
    const body = await readCloud("/v1/admin/users?" + query.toString());
    if (typeof body === "number") return body;
    return {
      ...page(body),
      users: list(body.users).map((row) => ({
        id: text(row.id),
        name: text(row.name),
        email: text(row.email),
        joinedAt: text(row.joinedAt),
        license: license(row.license),
        verified: row.verified === true,
        machines: count(row.machines),
        lastSeenAt: textOrNull(row.lastSeenAt),
        admin: row.admin === true,
        banned: row.banned === true,
      })),
    };
  });

export const getAdminUser = createServerFn({ method: "GET" })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    const body = await readCloud("/v1/admin/users/" + encodeURIComponent(data));
    if (typeof body === "number") return body;
    const user = record(body.user);
    return {
      user: {
        ...userSummary(user),
        verified: user.verified === true,
        admin: user.admin === true,
        banned: user.banned === true,
        banReason: textOrNull(user.banReason),
        banExpires: textOrNull(user.banExpires),
      },
      licenses: list(body.licenses).map((row) => ({
        id: text(row.id),
        status: oneOf(["active", "revoked"], row.status, "revoked"),
        source: oneOf(licenses, row.source, "granted"),
        amount: countOrNull(row.amount),
        currency: textOrNull(row.currency),
        receiptUrl: textOrNull(row.receiptUrl),
        at: text(row.at),
      })),
      sessions: list(body.sessions).map((row) => ({
        id: text(row.id),
        userAgent: textOrNull(row.userAgent),
        signedInAt: text(row.signedInAt),
        lastActiveAt: text(row.lastActiveAt),
        machine: row.machine === true,
        impersonated: row.impersonated === true,
      })),
      invites: list(body.invites).map((row) => ({
        id: text(row.id),
        kind: oneOf(["invite", "grant"], row.kind, "invite"),
        state: oneOf(inviteStates, row.state, "pending"),
        sentAt: text(row.sentAt),
        acceptedAt: textOrNull(row.acceptedAt),
      })),
      notes: list(body.notes).map((row) => ({
        id: text(row.id),
        text: text(row.text),
        author: textOrNull(row.author),
        at: text(row.at),
      })),
    };
  });
export type AdminUser = Exclude<Awaited<ReturnType<typeof getAdminUser>>, number>;

export const getAdminInvites = createServerFn({ method: "GET" })
  .validator((state: string) => state)
  .handler(async ({ data }) => {
    const body = await readCloud("/v1/admin/invites?state=" + encodeURIComponent(data));
    if (typeof body === "number") return body;
    return list(body.invites).map(invite);
  });

export const getAdminSales = createServerFn({ method: "GET" })
  .validator((current: number) => current)
  .handler(async ({ data }) => {
    const body = await readCloud("/v1/admin/sales?page=" + String(data));
    if (typeof body === "number") return body;
    return { ...page(body), sales: list(body.sales).map(sale) };
  });

/** `kind` says which email went out: "invite" to a new address, "grant" to an account. */
export async function sendInvite(email: string) {
  const { status, body } = await postCloud("/v1/admin/invites", { email });
  return { status, kind: body.kind === "grant" ? ("grant" as const) : ("invite" as const) };
}

/** Says why an invitation was not sent. */
export function inviteFailure(code: number, common: Messages["common"], owned: string) {
  if (code === 0) return common.connectionError;
  if (code === 409) return owned;
  return code === 502 ? common.emailDeliveryFailed : common.unknownError;
}

const status = async (path: string, body?: object) => (await postCloud(path, body)).status;
export const revokeInvite = (id: string) =>
  status(`/v1/admin/invites/${encodeURIComponent(id)}/revoke`);
export const revokeLicense = (id: string) =>
  status(`/v1/admin/licenses/${encodeURIComponent(id)}/revoke`);
export const addNote = (userId: string, note: string) =>
  status(`/v1/admin/users/${encodeURIComponent(userId)}/notes`, { text: note });
export const deleteNote = (id: string) =>
  status(`/v1/admin/notes/${encodeURIComponent(id)}/delete`);

// The account actions of Better Auth's admin plugin. Each resolves to an error message in the
// page's language, or to undefined on success.
type PluginResult = {
  error: {
    code?: string | undefined;
    message?: string | undefined;
    status?: number | undefined;
  } | null;
};
const plugin = async (call: () => Promise<PluginResult>) =>
  (await call().catch(() => ({ error: { status: 0 } }))).error;
export const banUser = (userId: string, banReason: string) =>
  plugin(() => auth.admin.banUser({ userId, ...(banReason ? { banReason } : {}) }));
export const unbanUser = (userId: string) => plugin(() => auth.admin.unbanUser({ userId }));
export const signOutEverywhere = (userId: string) =>
  plugin(() => auth.admin.revokeUserSessions({ userId }));
export const setAdmin = (userId: string, admin: boolean) =>
  plugin(() => auth.admin.setRole({ userId, role: admin ? "admin" : "user" }));
export const impersonate = (userId: string) => plugin(() => auth.admin.impersonateUser({ userId }));
export const stopImpersonating = () => plugin(() => auth.admin.stopImpersonating());
