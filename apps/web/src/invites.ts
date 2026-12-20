import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

import { apiOrigin } from "@/cloud.server";

// Mirror /v1/admin and /v1/invite in apps/cloud/src/invites.ts.
export type InviteState = "pending" | "accepted" | "revoked" | "expired";
export interface AdminOverview {
  invites: {
    id: string;
    email: string;
    kind: "invite" | "grant";
    state: InviteState;
    sentAt: string;
    expiresAt: string;
    acceptedAt: string | null;
  }[];
  users: {
    id: string;
    name: string;
    email: string;
    joinedAt: string;
    license: "purchased" | "granted" | null;
  }[];
}
export interface Invite {
  email: string;
  state: InviteState;
  account: boolean;
}

// The answers are checked field by field, as purchase.ts does, so a page never holds a wrong type.
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};
const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const oneOf = <T extends string>(options: readonly T[], value: unknown, fallback: T): T =>
  options.find((option) => option === value) ?? fallback;
const states = ["pending", "accepted", "revoked", "expired"] as const;

// Reads from the cloud Worker with the cookie of the current request. Resolves to the status when
// the Worker refuses or has nothing to say, and to 0 when it cannot answer within 5 seconds.
async function read(path: string): Promise<Record<string, unknown> | number> {
  const cookie = getRequestHeader("cookie");
  const response = await fetch(new URL(path, apiOrigin()), {
    headers: cookie ? { cookie } : {},
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!response) return 0;
  if (!response.ok || response.status === 204) return response.status;
  const body: unknown = await response.json().catch(() => null);
  return body ? record(body) : 0;
}

export const getAdminOverview = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data }): Promise<AdminOverview | number> => {
    const body = await read("/v1/admin?q=" + encodeURIComponent(data));
    if (typeof body === "number") return body;
    return {
      invites: list(body.invites).map((invite) => ({
        id: text(invite.id),
        email: text(invite.email),
        kind: oneOf(["invite", "grant"], invite.kind, "invite"),
        state: oneOf(states, invite.state, "pending"),
        sentAt: text(invite.sentAt),
        expiresAt: text(invite.expiresAt),
        acceptedAt: typeof invite.acceptedAt === "string" ? invite.acceptedAt : null,
      })),
      users: list(body.users).map((user) => ({
        id: text(user.id),
        name: text(user.name),
        email: text(user.email),
        joinedAt: text(user.joinedAt),
        license: user.license === "purchased" || user.license === "granted" ? user.license : null,
      })),
    };
  });

export const getAdminAccess = createServerFn({ method: "GET" }).handler(
  async () => (await read("/v1/admin/access")) === 204,
);

export const getInvite = createServerFn({ method: "GET" })
  .validator((token: string) => token)
  .handler(async ({ data }): Promise<Invite | number> => {
    const body = await read("/v1/invite?token=" + encodeURIComponent(data));
    if (typeof body === "number") return body;
    return {
      email: text(body.email),
      state: oneOf(states, body.state, "expired"),
      account: body.account === true,
    };
  });

// The browser posts through the site, which forwards to the cloud Worker. Each resolves to the
// HTTP status and the answer, or to status 0 when the site cannot be reached.
const send = (path: string, body?: object) =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).then(
    async (response) => ({
      status: response.status,
      body: record(await response.json().catch(() => null)),
    }),
    () => ({ status: 0, body: record(null) }),
  );

/** `kind` says which email went out: "invite" to a new address, "grant" to an account. */
export const sendInvite = async (email: string) => {
  const { status, body } = await send("/v1/admin/invites", { email });
  return { status, kind: body.kind === "grant" ? ("grant" as const) : ("invite" as const) };
};
export const revokeInvite = async (id: string) =>
  (await send(`/v1/admin/invites/${encodeURIComponent(id)}/revoke`)).status;
export const acceptInvite = async (token: string) => (await send("/v1/invite", { token })).status;
