import type { ThreadId, VfxEntry } from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { runtime, Session } from "../../atoms.ts";

/** The effects in the worktree of a thread. */
export const vfxList = Atom.family((threadId: ThreadId | undefined) =>
  threadId
    ? runtime.atom(Session.use(({ client }) => client.listVfx({ threadId })))
    : Atom.make(AsyncResult.success<readonly VfxEntry[]>([])),
);
