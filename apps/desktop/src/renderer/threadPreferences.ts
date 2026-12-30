import type { ProjectId, Thread } from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { workspaceValue } from "./workspaceStorage.ts";
const Entry = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  pinned: Schema.optionalKey(Schema.Boolean),
  archived: Schema.optionalKey(Schema.Boolean),
});
export const threadPreferences = Atom.family((id: ProjectId) =>
  workspaceValue("thread-list:" + id, Schema.Record(Schema.String, Entry)),
);
export function displayThreads(
  threads: readonly Thread[],
  options: Readonly<Record<string, typeof Entry.Type>>,
) {
  return threads.map((thread) => {
    const title = options[thread.id]?.title;
    return title ? { ...thread, title } : thread;
  });
}
export const historyCollapsed = Atom.family((id: ProjectId) =>
  workspaceValue("history-collapsed:" + id, Schema.Boolean),
);
/** Whether the list hides the threads that need nothing. */
export const settledFolded = Atom.family((id: ProjectId) =>
  workspaceValue("settled-folded:" + id, Schema.Boolean),
);
export const historyOpen = Atom.family((_id: ProjectId) => Atom.make(false).pipe(Atom.keepAlive));
