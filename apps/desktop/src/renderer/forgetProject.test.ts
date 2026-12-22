import "fake-indexeddb/auto";

import { assert, it, vi } from "@effect/vitest";
import { ProjectId, ThreadId } from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { draftImages, forgetDraftImages } from "./draftImages.ts";
import { draftMessage, starterDismissed, turnSettings, type DraftId } from "./drafts.ts";
import { threadPreferences } from "./threadPreferences.ts";
import { forgetWorkspaceValues } from "./workspaceStorage.ts";

const values = new Map<string, string>();
vi.stubGlobal("window", {
  localStorage: new Proxy(
    {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    },
    {
      ownKeys: () => [...values.keys()],
      getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
    },
  ),
});
const storedImages = () =>
  new Promise<IDBValidKey[]>((resolve) => {
    const open = indexedDB.open("rofoundry-draft-images", 1);
    open.addEventListener("success", () => {
      const request = open.result.transaction("images").objectStore("images").getAllKeys();
      request.addEventListener("success", () => {
        open.result.close();
        resolve(request.result);
      });
    });
  });

it("forgets what the window stored for one project and its threads only", async () => {
  const registry = AtomRegistry.make();
  const fill = () => {
    const project = ProjectId.make(crypto.randomUUID());
    const thread = ThreadId.make(crypto.randomUUID());
    const draft: DraftId = `draft:${project}:${crypto.randomUUID()}`;
    registry.set(threadPreferences(project), { [thread]: { pinned: true } });
    registry.set(starterDismissed(project), true);
    registry.set(turnSettings(thread), { mode: "ask" });
    registry.set(draftMessage(thread), "Unsent");
    registry.set(draftMessage(draft), "New idea");
    for (const key of [thread, draft])
      registry.set(draftImages(key), [{ id: "1", name: "a.png", url: "data:image/png;base64,AA" }]);
    return { ids: [project, thread], images: [thread, draft] };
  };
  const deleted = fill();
  const kept = fill();
  await vi.waitFor(async () => assert.lengthOf(await storedImages(), 4));
  assert.strictEqual(values.size, 10);

  forgetWorkspaceValues(registry, deleted.ids);
  await forgetDraftImages(deleted.ids);

  assert.strictEqual(values.size, 5);
  for (const key of values.keys()) assert.isTrue(kept.ids.some((id) => key.includes(id)));
  assert.sameMembers(await storedImages(), kept.images);
});
