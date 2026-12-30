import { RegistryContext } from "@effect/atom-react";
import type { ProjectId } from "@rofoundry/contracts";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { useContext } from "react";
import {
  draftHasContent,
  draftSetup,
  isDraft,
  selectionFor,
  showThread,
  threadSelection,
  type DraftKey,
} from "./drafts.ts";
import { composerPhase, dictationAtom, dictationControlAtom } from "./speech/dictation.ts";

/**
 * Puts a thread or a draft on screen. A recording for the one it replaces ends, and its text goes
 * there. An empty draft leaves the list.
 */
export function openThread(
  registry: AtomRegistry.AtomRegistry,
  projectId: ProjectId,
  id: DraftKey,
) {
  const atom = threadSelection(projectId);
  const state = registry.get(atom);
  if (!state) {
    registry.set(atom, selectionFor(projectId, id));
    return;
  }
  if (state.active === id) return;
  const left = state.active;
  const dictation = registry.get(dictationControlAtom);
  const phase = composerPhase(registry.get(dictationAtom), left);
  if (phase === "starting" || phase === "recording") dictation.release();
  const keep = !isDraft(left) || dictation.pending(left) || draftHasContent(registry, left);
  if (isDraft(left) && !keep) registry.set(draftSetup(left), undefined);
  registry.set(atom, showThread(state, id, keep));
}

export function useOpenThread(projectId: ProjectId) {
  const registry = useContext(RegistryContext);
  return (id: DraftKey) => openThread(registry, projectId, id);
}
