import { expect, test } from "vitest";
import type { ReleaseNote } from "../src/shared/releaseNotes.ts";
import { readChanges } from "./changes.ts";
import { addRelease, selectionSummary, titleSummary } from "./release-notes.ts";

const merge = (number: number, title: string) =>
  `Merge pull request #${number} from Trio-Forge-Studio/branch\x1f${title}\n\x1e\n`;
const changes = readChanges(
  [
    merge(1, "fix(desktop): smooth the performance meters"),
    merge(2, "perf(ci): skip the suites a pull request cannot affect"),
    merge(3, "feat!: make models in Blender"),
    merge(4, "Remove the game map"),
    merge(5, "refactor(desktop): split the shell"),
    merge(6, "fix(web,desktop): open links in the browser"),
    "Merge branch 'main' into feat/models\x1f\x1e\n",
    "chore(release): prepare Rofoundry 0.4.2\x1f\x1e\n",
  ].join(""),
);

test("release notes keep what people notice in the app, features first", () => {
  expect(titleSummary(changes)).toEqual({
    highlights: {
      en: [
        { text: "Make models in Blender" },
        { text: "Remove the game map" },
        { text: "Smooth the performance meters" },
        { text: "Open links in the browser" },
      ],
    },
    covered: 4,
  });
});

test("internal work alone is nothing new in the app", () => {
  const log = [
    "fix(cloud): import thumbnails from the source's new host\x1f\x1e\n",
    merge(7, "test: delete redundant tests"),
  ].join("");
  expect(readChanges(log)).toEqual([]);
});

test("a summary covers each change once and cannot name one that does not exist", () => {
  const highlight = (...numbers: number[]) => ({
    changes: numbers,
    written: {
      en: { label: "Models", text: "Make models." },
      fr: { label: "Modèles", text: "Créez des modèles." },
    },
  });
  const answer = (...highlights: unknown[]) => JSON.stringify({ highlights });
  expect(selectionSummary(answer(highlight(1, 2), highlight(2)), changes)).toMatchObject({
    highlights: { fr: [{ label: "Modèles" }, { label: "Modèles" }] },
    covered: 2,
  });
  expect(() => selectionSummary(answer(highlight(9)), changes)).toThrow(/unknown change 9/);
});

test("a feed keeps its ten newest releases and skips one with nothing to tell", () => {
  const release = (version: string, more = 1): ReleaseNote => ({
    version,
    date: "2026-12-30T00:00:00Z",
    highlights: { en: [] },
    more,
  });
  const history = Array.from({ length: 10 }, (_, index) => release(`1.0.${10 - index}`));
  const next = addRelease(history, release("1.0.11"));
  expect(next.map(({ version }) => version)).toEqual([
    "1.0.11",
    ...history.slice(0, 9).map(({ version }) => version),
  ]);
  expect(addRelease(history, release("1.0.11", 0))).toEqual(history);
  expect(addRelease(next, release("1.0.11"))).toEqual(next);
});
