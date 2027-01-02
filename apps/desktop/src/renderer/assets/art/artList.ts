import type { ArtRow, ThreadId } from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { runtime, Session } from "../../atoms.ts";

/** The models and animations in the worktree of a thread. */
export const artList = Atom.family((threadId: ThreadId | undefined) =>
  threadId
    ? runtime.atom(Session.use(({ client }) => client.listArt({ threadId })))
    : Atom.make(AsyncResult.success<readonly ArtRow[]>([])),
);
