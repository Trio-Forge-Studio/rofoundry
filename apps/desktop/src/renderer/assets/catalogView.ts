import type { ProjectId, ThreadId, WorktreeKind } from "@rofoundry/contracts";
import type { CreatorStart } from "./creatorState.ts";
import * as Atom from "effect/reactivity/Atom";
import { emptyFilters, type CatalogFilters } from "./catalogModel.ts";
type CatalogView = {
  filters: CatalogFilters;
  layout: "grid" | "list";
  selection:
    | { id: string; version: number | null }
    | { threadId: ThreadId; story: string }
    | { community: true }
    | null;
  worktree: ThreadId | null;
  importedDocument?: { threadId: ThreadId; file: string; kind: WorktreeKind };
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
