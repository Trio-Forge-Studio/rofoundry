import {
  ProjectId,
  Provider,
  type Thread,
  ThreadId,
  type TurnInput,
  TurnOptions,
} from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import type { ProjectView } from "./projectViews.tsx";
import { readWorkspaceValue, workspaceValue } from "./workspaceStorage.ts";
import { draftFiles, unsentFiles } from "./draftFiles.ts";
import { draftImages, preparingImages, unsentImages } from "./draftImages.ts";

const DraftId = Schema.TemplateLiteral(["draft:", Schema.String]);
export type DraftId = typeof DraftId.Type;
const DraftKey = Schema.Union([DraftId, ThreadId]);
export type DraftKey = typeof DraftKey.Type;
export function isDraft(id: string): id is DraftId {
  return id.startsWith("draft:");
}
const Setup = Schema.Struct({ provider: Provider, settings: Schema.optionalKey(TurnOptions) });
export const projectView = Atom.family((_id: ProjectId | undefined) =>
  Atom.make<ProjectView>("agents").pipe(Atom.keepAlive),
);

const Selection = Schema.Struct({
  /** The thread or the draft on screen. */
  active: DraftKey,
  /** Unsent new threads, newest first. The one on screen is among them. */
  drafts: Schema.Array(DraftId),
});
export type Selection = typeof Selection.Type;
const selectionKey = (id: ProjectId) => `thread-selection-v1:${id}`;

type Tiles = string | { readonly first: Tiles; readonly second: Tiles };
const Tiles: Schema.Codec<Tiles> = Schema.Union([
  Schema.String,
  Schema.Struct({
    first: Schema.suspend(() => Tiles),
    second: Schema.suspend(() => Tiles),
  }),
]);
/** What a version that tiled several threads saved. Its drafts must not get lost. */
const Mosaic = Schema.Struct({
  layout: Tiles,
  active: DraftKey,
  hiddenDrafts: Schema.Array(DraftId),
});
const tileIds = (tiles: Tiles): readonly string[] =>
  typeof tiles === "string" ? [tiles] : [...tileIds(tiles.first), ...tileIds(tiles.second)];

function savedSelection(id: ProjectId): Selection | undefined {
  const saved = readWorkspaceValue(selectionKey(id), Selection);
  if (saved) return saved;
  const mosaic = readWorkspaceValue(`mosaic-v1:${id}`, Mosaic);
  return (
    mosaic && {
      active: mosaic.active,
      drafts: [...tileIds(mosaic.layout).filter(isDraft), ...mosaic.hiddenDrafts],
    }
  );
}

export const starterDismissed = Atom.family((id: ProjectId) =>
  workspaceValue("starter-dismissed:" + id, Schema.Boolean),
);
/** Undefined until the project's threads are known. */
export const threadSelection = Atom.family((id: ProjectId) =>
  workspaceValue(selectionKey(id), Selection, false).pipe(Atom.keepAlive),
);
export const draftSetup = Atom.family((id: DraftId) => workspaceValue(`setup-v1:${id}`, Setup));
export const turnSettings = Atom.family((id: ThreadId) =>
  workspaceValue(`turn-settings-v1:${id}`, TurnOptions),
);
export const draftMessage = Atom.family((id: DraftKey) =>
  workspaceValue(`prompt-v1:${id}`, Schema.String),
);

/** The unsent new threads a project had when it was last open. */
function savedDrafts(projectId: ProjectId, saved = savedSelection(projectId)) {
  return [...new Set(saved?.drafts)].filter((id) => draftProject(id) === projectId);
}

export function initialSelection(projectId: ProjectId, threads: readonly Thread[]): Selection {
  const saved = savedSelection(projectId);
  const drafts = savedDrafts(projectId, saved);
  if (
    saved &&
    (threads.some(({ id }) => id === saved.active) || drafts.some((id) => id === saved.active))
  )
    return { active: saved.active, drafts };
  const recent = threads.findLast((thread) => !thread.parentThreadId);
  if (recent) return { active: recent.id, drafts };
  const draft: DraftId = drafts[0] ?? `draft:${projectId}`;
  return { active: draft, drafts: drafts.length ? drafts : [draft] };
}

/** The selection for a thread that opens before the project's own is known, as from an alert. */
export function selectionFor(projectId: ProjectId, id: DraftKey): Selection {
  return showThread({ active: id, drafts: savedDrafts(projectId) }, id, true);
}

/** Puts a thread or a draft on screen. The draft it replaces stays listed only with `keep`. */
export function showThread({ active, drafts }: Selection, id: DraftKey, keep: boolean): Selection {
  const listed = keep || active === id ? drafts : drafts.filter((draft) => draft !== active);
  return {
    active: id,
    drafts: isDraft(id) && !listed.includes(id) ? [id, ...listed] : listed,
  };
}

/** The project a draft belongs to: `draft:<project>` or `draft:<project>:<id>`. */
export function draftProject(id: DraftId) {
  return ProjectId.make(id.slice("draft:".length).split(":")[0]!);
}

/** Whether a draft has text, images or files that leaving it must not lose. */
export function draftHasContent(registry: AtomRegistry.AtomRegistry, id: DraftId) {
  return (
    !!registry.get(draftMessage(id)) ||
    registry.get(draftImages(id)).length > 0 ||
    registry.get(preparingImages(id)) > 0 ||
    !!registry.get(draftFiles(id))?.length
  );
}

/** Lists a draft that lost its place in the list before its text arrived. */
export function revealDraft(registry: AtomRegistry.AtomRegistry, id: DraftId) {
  const atom = threadSelection(draftProject(id));
  const state = registry.get(atom);
  if (!state || state.drafts.includes(id)) return;
  registry.set(atom, { ...state, drafts: [id, ...state.drafts] });
}

export function acceptStartedThread(
  registry: AtomRegistry.AtomRegistry,
  id: DraftId,
  thread: Thread,
  input: TurnInput,
) {
  const draft = draftMessage(id);
  if (registry.get(draft) === input.prompt) registry.set(draft, undefined);
  const images = draftImages(id);
  registry.set(images, unsentImages(registry.get(images), input.images));
  const files = draftFiles(id);
  registry.set(files, unsentFiles(registry.get(files), input.files));
  registry.set(turnSettings(thread.id), registry.get(draftSetup(id))?.settings);
  registry.set(draftSetup(id), undefined);
  const atom = threadSelection(thread.projectId);
  const state = registry.get(atom);
  if (!state) return;
  registry.set(atom, {
    active: state.active === id ? thread.id : state.active,
    drafts: state.drafts.filter((other) => other !== id),
  });
}
