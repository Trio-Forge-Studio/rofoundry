import { createServerFn } from "@tanstack/react-start";

import { postCloud } from "@/cloud";
import { readCloud } from "@/cloud.server";
import { oneOf, text } from "@/parse";

// Mirrors /v1/invite in apps/cloud/src/invites.ts.
export const inviteStates = ["pending", "accepted", "revoked", "expired"] as const;
export type InviteState = (typeof inviteStates)[number];
export interface Invite {
  email: string;
  state: InviteState;
  account: boolean;
}

export const getInvite = createServerFn({ method: "GET" })
  .validator((token: string) => token)
  .handler(async ({ data }): Promise<Invite | number> => {
    const body = await readCloud("/v1/invite?token=" + encodeURIComponent(data));
    if (typeof body === "number") return body;
    return {
      email: text(body.email),
      state: oneOf(inviteStates, body.state, "expired"),
      account: body.account === true,
    };
  });

export const acceptInvite = async (token: string) =>
  (await postCloud("/v1/invite", { token })).status;
