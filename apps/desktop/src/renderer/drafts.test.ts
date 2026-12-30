import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, vi } from "vitest";
import { workspaceSaveFailed } from "./workspaceStorage.ts";
import { draftImages, imageUploads, preparingImages } from "./draftImages.ts";
import {
  acceptStartedThread,
  draftHasContent,
  draftMessage,
  draftSetup,
  initialSelection,
  revealDraft,
  showThread,
  threadSelection,
  turnSettings,
} from "./drafts.ts";
import { openThread } from "./openThread.ts";

const first = ThreadId.make(crypto.randomUUID());
const second = ThreadId.make(crypto.randomUUID());

function profile() {
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
  vi.stubGlobal("window", { localStorage: storage });
  return storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeRegistry() {
  return AtomRegistry.make({
    scheduleTask(task) {
      queueMicrotask(task);
      return () => {};
    },
  });
}

it("releases empty and cleared drafts after leaving a thread", async () => {
  const registry = makeRegistry();
  const empty = draftMessage(first);
  const cleared = draftMessage(second);
  const leave = registry.mount(empty);
  assert.strictEqual(registry.get(empty), undefined);
  leave();
  registry.set(cleared, "unsent");
  registry.set(cleared, undefined);
  await Promise.resolve();
  assert.isFalse(registry.has(empty));
  assert.isFalse(registry.has(cleared));
  assert.strictEqual(registry.get(cleared), undefined);
  registry.dispose();
});

it("restores exact text per thread and registry after navigation", async () => {
  const registry = makeRegistry();
  const other = makeRegistry();
  registry.set(draftMessage(first), "  \n");
  registry.set(draftMessage(second), "next message");
  other.set(draftMessage(first), "another window");
  await Promise.resolve();
  assert.strictEqual(registry.get(draftMessage(first)), "  \n");
  assert.strictEqual(registry.get(draftMessage(second)), "next message");
  assert.strictEqual(other.get(draftMessage(first)), "another window");
  assert.strictEqual(other.get(draftMessage(second)), undefined);
  registry.dispose();
  other.dispose();
});

it("only notifies subscribers to the edited thread", () => {
  const registry = AtomRegistry.make();
  const updates: (string | undefined)[] = [];
  const stop = registry.subscribe(draftMessage(first), (value) => updates.push(value), {
    immediate: true,
  });
  registry.set(draftMessage(second), "unrelated");
  registry.set(draftMessage(first), "mine");
  assert.deepStrictEqual(updates, [undefined, "mine"]);
  stop();
  registry.dispose();
});

it("keeps a new prompt separate from chats and other projects after navigation", async () => {
  const registry = makeRegistry();
  const project = ProjectId.make(first);
  const other = ProjectId.make(second);
  registry.set(draftMessage(`draft:${project}`), "  new game\n");
  registry.set(draftMessage(first), "follow up");
  await Promise.resolve();
  assert.strictEqual(registry.get(draftMessage(`draft:${other}`)), undefined);
  assert.strictEqual(registry.get(draftMessage(`draft:${project}`)), "  new game\n");
  registry.set(draftMessage(`draft:${project}`), undefined);
  assert.strictEqual(registry.get(draftMessage(first)), "follow up");
  registry.dispose();
});

const accepted = {
  id: first,
  projectId: ProjectId.make("game"),
  title: "Double jump",
  provider: "codex" as const,
  defaultModel: null,
  folder: "game",
  branch: "jump",
  baseCommit: "base",
  createdAt: "today",
};
const project = accepted.projectId;
const a = `draft:${project}:first` as const;
const b = `draft:${project}:second` as const;
const later = { ...accepted, id: second };

it("opens the latest thread that no agent started, or a new one in an empty project", () => {
  profile();
  const delegated = { ...accepted, id: ThreadId.make(crypto.randomUUID()), parentThreadId: first };
  assert.deepStrictEqual(initialSelection(project, [accepted, later, delegated]), {
    active: second,
    drafts: [],
  });
  const draft = `draft:${project}` as const;
  assert.deepStrictEqual(initialSelection(project, []), { active: draft, drafts: [draft] });
});

it("keeps the draft it replaces only when asked, and lists each draft once", () => {
  const writing = showThread({ active: first, drafts: [b] }, a, true);
  assert.deepStrictEqual(writing, { active: a, drafts: [a, b] });
  assert.deepStrictEqual(showThread(writing, first, true), { active: first, drafts: [a, b] });
  assert.deepStrictEqual(showThread(writing, first, false), { active: first, drafts: [b] });
  assert.deepStrictEqual(showThread(writing, a, false), writing);
});

it("leaves an empty draft behind and keeps one with text", () => {
  profile();
  const registry = makeRegistry();
  const atom = threadSelection(project);
  registry.set(atom, { active: first, drafts: [] });
  openThread(registry, project, a);
  registry.set(draftSetup(a), { provider: "codex" });
  openThread(registry, project, first);
  assert.deepStrictEqual(registry.get(atom), { active: first, drafts: [] });
  assert.isUndefined(registry.get(draftSetup(a)));
  openThread(registry, project, b);
  registry.set(draftMessage(b), "unsent");
  openThread(registry, project, first);
  assert.deepStrictEqual(registry.get(atom), { active: first, drafts: [b] });
  registry.dispose();
});

it("opens a thread in a project that was not shown yet without losing its drafts", () => {
  profile();
  const before = makeRegistry();
  before.set(threadSelection(project), { active: first, drafts: [a] });
  before.dispose();
  const registry = makeRegistry();
  openThread(registry, project, second);
  assert.deepStrictEqual(registry.get(threadSelection(project)), { active: second, drafts: [a] });
  registry.dispose();
});

it("replaces only the matching draft when worktrees start out of order", () => {
  profile();
  const registry = makeRegistry();
  const atom = threadSelection(project);
  const settings = { model: "selected", mode: "acceptEdits" as const };
  registry.set(atom, { active: b, drafts: [b, a] });
  registry.set(draftMessage(a), "Inspect");
  registry.set(draftMessage(b), "Build");
  registry.set(draftSetup(a), { provider: "codex", settings });
  acceptStartedThread(registry, b, later, { prompt: "Build" });
  assert.deepStrictEqual(registry.get(atom), { active: second, drafts: [a] });
  assert.strictEqual(registry.get(draftMessage(a)), "Inspect");
  assert.isUndefined(registry.get(draftMessage(b)));
  acceptStartedThread(registry, a, accepted, { prompt: "Inspect", ...settings });
  assert.deepStrictEqual(registry.get(atom), { active: second, drafts: [] });
  assert.deepStrictEqual(registry.get(turnSettings(first)), settings);
  assert.isUndefined(registry.get(turnSettings(second)));
  assert.isUndefined(registry.get(draftMessage(a)));
  registry.dispose();
});

it("keeps an unsent reply and its options on restart and forgets sent or cleared text", () => {
  profile();
  const settings = { model: "selected", effort: "high" as const };
  const registry = makeRegistry();
  registry.set(threadSelection(project), { active: a, drafts: [a] });
  registry.set(draftSetup(a), { provider: "codex", settings });
  registry.set(draftMessage(a), "Start here");
  acceptStartedThread(registry, a, accepted, { prompt: "Start here" });
  registry.set(draftMessage(first), "  check\nthis  ");
  registry.set(draftMessage(second), "discard");
  registry.set(draftMessage(second), undefined);
  registry.dispose();

  const reopened = makeRegistry();
  assert.deepStrictEqual(initialSelection(project, [accepted, later]), {
    active: first,
    drafts: [],
  });
  assert.strictEqual(reopened.get(draftMessage(first)), "  check\nthis  ");
  assert.deepStrictEqual(reopened.get(turnSettings(first)), settings);
  assert.isUndefined(reopened.get(draftMessage(a)));
  assert.isUndefined(reopened.get(draftSetup(a)));
  assert.isUndefined(reopened.get(draftMessage(second)));
  reopened.dispose();
});

it("prunes a deleted thread, duplicate drafts and drafts belonging to another project", () => {
  profile();
  const registry = makeRegistry();
  registry.set(threadSelection(project), {
    active: second,
    drafts: [a, a, "draft:elsewhere:note"],
  });
  registry.dispose();
  assert.deepStrictEqual(initialSelection(project, [accepted]), { active: first, drafts: [a] });
});

it("keeps the thread and every draft of a layout that tiled several threads", () => {
  const storage = profile();
  const hidden = `draft:${project}:hidden` as const;
  storage.setItem(
    `mosaic-v1:${project}`,
    JSON.stringify({
      layout: {
        axis: "x",
        ratio: 0.5,
        first,
        second: { axis: "y", ratio: 0.5, first: a, second: b },
      },
      active: first,
      focused: false,
      hiddenDrafts: [hidden],
    }),
  );
  assert.deepStrictEqual(initialSelection(project, [accepted, later]), {
    active: first,
    drafts: [a, b, hidden],
  });
});

it("keeps a draft editable in memory after a storage failure", async () => {
  const storage = profile();
  const registry = makeRegistry();
  const draft = draftMessage(first);
  registry.set(draft, "old");
  vi.spyOn(storage, "setItem").mockImplementationOnce(() => {
    throw new Error("Quota exceeded");
  });
  registry.set(draft, "new");
  await Promise.resolve();
  assert.isTrue(registry.get(workspaceSaveFailed));
  assert.strictEqual(registry.get(draft), "new");
  registry.set(draft, "saved");
  assert.isFalse(registry.get(workspaceSaveFailed));
  registry.dispose();
  const next = makeRegistry();
  assert.strictEqual(next.get(draft), "saved");
  next.dispose();
});

it("counts images as content and forgets the images a first turn sent", () => {
  profile();
  const registry = AtomRegistry.make();
  const images = ["bug", "idea"].map((name) => ({
    id: name,
    name: name + ".png",
    url: "data:image/png;base64," + btoa(name),
  }));
  assert.isFalse(draftHasContent(registry, a));
  registry.set(preparingImages(a), 1);
  assert.isTrue(draftHasContent(registry, a));
  registry.set(preparingImages(a), 0);
  registry.set(draftImages(a), images);
  assert.isTrue(draftHasContent(registry, a));
  acceptStartedThread(registry, a, accepted, {
    prompt: "Look",
    images: imageUploads(images.slice(0, 1)),
  });
  assert.deepStrictEqual(registry.get(draftImages(a)), images.slice(1));
});

it("lists a draft again when it left the list", () => {
  profile();
  const registry = AtomRegistry.make();
  registry.set(threadSelection(project), { active: first, drafts: [b] });
  revealDraft(registry, b);
  revealDraft(registry, a);
  revealDraft(registry, a);
  assert.deepStrictEqual(registry.get(threadSelection(project))?.drafts, [a, b]);
});
