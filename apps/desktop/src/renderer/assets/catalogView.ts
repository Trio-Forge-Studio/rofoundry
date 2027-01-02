import type { ProjectId, ThreadId } from "@rofoundry/contracts";
import type { CreatorStart } from "./creatorState.ts";
import * as Atom from "effect/reactivity/Atom";
import { emptyFilters, type CatalogFilters } from "./catalogModel.ts";
/** A model, a clip or an effect in the worktree of a thread, open in its viewer. */
export type OpenedFile = { threadId: ThreadId; viewer: "model" | "vfx"; file: string };

type CatalogView = {
  filters: CatalogFilters;
  layout: "grid" | "list";
  selection:
    | { id: string; version: number | null }
    | { threadId: ThreadId; story: string }
    | OpenedFile
    | { community: true }
    | null;
  worktree: ThreadId | null;
  start: CreatorStart | null;
  nonce: number;
  notice: string | number;
};

export const catalogView = Atom.family((_id: ProjectId) =>
  Atom.make<CatalogView>({
    filters: emptyFilters,
    layout: "grid",
    selection: null,
    worktree: null,
    start: null,
    nonce: 0,
    notice: "",
  }).pipe(Atom.keepAlive),
);
