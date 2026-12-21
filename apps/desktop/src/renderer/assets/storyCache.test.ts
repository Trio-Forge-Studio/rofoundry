import { ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vitest";
import { storyCatalog, storyThumbnail } from "./storyCache.ts";

const client = vi.hoisted(() => ({ listStories: vi.fn(), storyThumbnail: vi.fn() }));

vi.mock("../atoms.ts", () => ({
  runtime: { atom: (value: Effect.Effect<unknown>) => Atom.make(value) },
  Session: {
    use: (fn: (value: { client: typeof client }) => Effect.Effect<unknown>) =>
      Effect.suspend(() => fn({ client })),
  },
}));

it("shares renders across navigation and keeps the previous image during a background render", () => {
  const registry = AtomRegistry.make();
  const thread = ThreadId.make(crypto.randomUUID());
  const story = "tests/hud.story.luau";
  const list = storyCatalog(thread);
  const cover = storyThumbnail(thread, story);
  client.listStories.mockReturnValue(Effect.succeed({ stories: [story], revision: "original" }));
  client.storyThumbnail.mockReturnValue(Effect.succeed("first"));
  try {
    registry.mount(list);
    const leave = registry.mount(cover);
    expect(AsyncResult.getOrElse(registry.get(cover), () => undefined)).toBe("first");
    leave();
    const reopened = storyThumbnail(thread, story);
    registry.mount(reopened);
    registry.refresh(list);
    expect(AsyncResult.getOrElse(registry.get(reopened), () => undefined)).toBe("first");
    expect(client.storyThumbnail).toHaveBeenCalledTimes(1);
    expect(client.storyThumbnail).toHaveBeenLastCalledWith({
      threadId: thread,
      story,
      catalogRevision: "original",
      force: false,
    });
    registry.refresh(reopened);
    registry.get(reopened);
    expect(client.storyThumbnail).toHaveBeenLastCalledWith({
      threadId: thread,
      story,
      catalogRevision: "original",
      force: true,
    });

    client.storyThumbnail.mockReturnValue(Effect.never);
    client.listStories.mockReturnValue(Effect.succeed({ stories: [story], revision: "updated" }));
    registry.refresh(list);
    const pending = registry.get(reopened);
    expect(pending.waiting).toBe(true);
    expect(AsyncResult.getOrElse(pending, () => undefined)).toBe("first");
    expect(client.storyThumbnail).toHaveBeenCalledTimes(3);
    expect(client.storyThumbnail).toHaveBeenLastCalledWith({
      threadId: thread,
      story,
      catalogRevision: "updated",
      force: false,
    });

    const other = storyThumbnail(ThreadId.make(crypto.randomUUID()), story);
    expect(AsyncResult.isInitial(registry.get(other))).toBe(true);
  } finally {
    registry.dispose();
  }
});
