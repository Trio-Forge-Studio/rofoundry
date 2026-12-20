import { type Publication, type Review, ThreadId } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi, onTestFinished } from "vitest";
import ReviewDialog from "./ReviewDialog.tsx";
import { ReviewFilm } from "./ReviewDetails.tsx";
import * as atoms from "./atoms.ts";

vi.mock("./Dialogs.tsx", () => ({
  Modal: ({ children }: { children: ReactNode }) => children,
}));

const threadId = ThreadId.make(crypto.randomUUID());
const film = {
  durationMs: 2500,
  frames: 9,
  player: 2,
  width: 640,
  height: 360,
  sha256: "b".repeat(64),
};
const staged: Publication = {
  id: crypto.randomUUID(),
  projectId: "game",
  threadId,
  commit: "a".repeat(40),
  artifactSha256: "b".repeat(64),
  target: "staging",
  acceptedBy: "tester",
  acceptedAt: "2026-02-01T10:00:00Z",
  version: 18,
  universeId: "1000",
  placeId: "1111",
  stagedId: null,
};

function render(last: Publication, pending: Review | null = null) {
  return renderToStaticMarkup(
    <ReviewDialog
      threadId={threadId}
      dismiss={() => {}}
      status={{ last, pending, history: [last] }}
    />,
  );
}

it("offers promotion only in the thread with the latest unpromoted build", () => {
  const html = render(staged);
  expect(html).toContain(staged.commit);
  expect(html).toContain("Staging v18");
  expect(html).toContain("Accepted by tester");
  expect(html).toContain("Universe 1000 · Place 1111");
  const disabled = /<button[^>]*disabled[^>]*>Promote to live/;
  expect(html).toContain("Promote to live");
  expect(html).not.toMatch(disabled);
  expect(render({ ...staged, threadId: crypto.randomUUID() })).toMatch(disabled);
  expect(render({ ...staged, artifactSha256: null })).toMatch(disabled);
  expect(render({ ...staged, target: "live", stagedId: staged.id })).toMatch(disabled);
});

it("plays and downloads the same local film for the selected round", () => {
  const round = crypto.randomUUID();
  const source = vi
    .spyOn(atoms, "reviewFilmAtom")
    .mockReturnValue(Atom.make(AsyncResult.success("blob:local")));
  onTestFinished(() => source.mockRestore());
  const html = renderToStaticMarkup(
    <ReviewFilm
      threadId={threadId}
      commit={staged.commit}
      round={round}
      scenario="duo"
      film={film}
    />,
  );
  expect(source).toHaveBeenCalledWith({ threadId, commit: staged.commit, round });
  expect(html).toContain('aria-label="duo film, player 2"');
  expect(html).toContain("controls");
  expect(html).toContain('src="blob:local"');
  expect(html).toContain('href="blob:local"');
  expect(html).toContain('download="duo-p2-' + round + '.mp4"');
  expect(html).toContain("640 × 360 · 9 captured frames");
  expect(html).not.toContain("autoplay");
});
