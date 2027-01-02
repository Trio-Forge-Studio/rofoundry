import { ProjectId, type Project, type Thread, ThreadId } from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { MyGame } from "./MyGame.tsx";

const state = vi.hoisted(() => ({
  threads: vi.fn(),
  review: vi.fn(),
}));

vi.mock("../atoms.ts", () => ({
  threadsAtom: (id: ProjectId) => Atom.make(state.threads(id)),
  reviewAtom: (id: ThreadId) => Atom.make(state.review(id)),
  projectsAtom: Atom.make([]),
  gameStatusAtom: () => () => Atom.make(AsyncResult.success(null)),
}));

vi.mock("../Dialogs.tsx", () => ({ Modal: () => null }));
vi.mock("./useAssets.ts", () => ({ useAssets: () => ({ assets: [], loading: false, error: "" }) }));

const project: Project = {
  id: ProjectId.make("game"),
  name: "My Roblox game",
  folder: "project",
  icon: { kind: "automatic" },
  defaultModel: null,
  defaultProvider: null,
  defaultEffort: null,
  game: null,
  paused: false,
  createdAt: "",
};
const thread: Thread = {
  id: ThreadId.make(crypto.randomUUID()),
  projectId: project.id,
  title: "Inventory work",
  branch: "inventory",
  folder: "worktree",
  baseCommit: "a".repeat(40),
  defaultModel: null,
  createdAt: "",
  provider: "codex",
};

const actions = { onCreate: vi.fn(), onView: vi.fn(), onSelect: vi.fn(), composer: null };
beforeEach(() => {
  vi.clearAllMocks();
  state.threads.mockReturnValue(AsyncResult.success([]));
  state.review.mockReturnValue(
    AsyncResult.success({
      history: [{ target: "staging", version: 3 }],
      pending: { evidence: [] },
    }),
  );
});

it("shows the project library", () => {
  const html = renderToStaticMarkup(<MyGame project={project} {...actions} />);

  expect(html).toContain("New thread");
  expect(html).toContain(project.name);
  expect(html).toContain("0 saved");
  expect(html).toContain("Analytics");
  expect(html).toContain("Planned");
});

it("reviews the newest thread", () => {
  const other = { ...thread, id: ThreadId.make(crypto.randomUUID()), title: "Building" };
  state.threads.mockReturnValue(AsyncResult.success([other, thread]));
  const html = renderToStaticMarkup(<MyGame project={project} {...actions} />);
  expect(state.review).toHaveBeenLastCalledWith(thread.id);
  expect(html).toContain("Staging v3");
  expect(html).toContain("No pending review evidence");
});

it("leaves subagents out of the recent threads", () => {
  const agent = {
    ...thread,
    id: ThreadId.make(crypto.randomUUID()),
    title: "Delegated task",
    parentThreadId: thread.id,
  };
  state.threads.mockReturnValue(AsyncResult.success([thread, agent]));
  const html = renderToStaticMarkup(<MyGame project={project} {...actions} />);
  expect(html).not.toContain(agent.title);
});

it("lists the six newest threads, newest first", () => {
  const threads = Array.from({ length: 8 }, (_, index) => ({
    ...thread,
    id: ThreadId.make(crypto.randomUUID()),
    title: "Task " + index,
  }));
  state.threads.mockReturnValue(AsyncResult.success(threads));
  const html = renderToStaticMarkup(<MyGame project={project} {...actions} />);
  const recent = html.slice(html.indexOf('data-slot="recent-threads"'), html.indexOf("<dl"));
  expect(recent.match(/Task \d/g)).toEqual([7, 6, 5, 4, 3, 2].map((index) => "Task " + index));
});
