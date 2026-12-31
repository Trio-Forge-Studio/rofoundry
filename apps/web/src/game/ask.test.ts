import { expect, it } from "vitest";

import { messagesFor, type Locale } from "../i18n/index.ts";
import { compose, merge, type Change } from "./ask.ts";
import { Game } from "./game.ts";

const game = (locale: Locale) => new Game(locale, messagesFor(locale).home, "€1.00");
const changesOf = (page: Game, sentence: string) => {
  const answer = page.parse(sentence);
  return answer.kind === "changes" ? answer.changes : [];
};

it.each(["en", "fr"] as const)("does everything the %s page suggests", (locale) => {
  const page = game(locale);
  const { hero, talk, ideas, make, end } = page.text;
  const suggestions = [
    ...hero.hint,
    hero.first,
    ...talk.phrases,
    ...ideas.asks,
    ...Object.values(make.requests),
    end.placeholder,
  ];
  // A request the game does not understand turns into a sign with its words.
  const unknown = suggestions.filter((sentence) => {
    const changes = changesOf(page, sentence);
    return !changes.length || changes.some(({ key }) => key === "sign");
  });
  expect(unknown).toEqual([]);
  expect(page.ideas).toHaveLength(3);
  expect(page.parse(talk.undoRequest).kind).toBe("undo");
});

it("reads several changes, colours and materials in one sentence", () => {
  const en = game("en");
  expect(compose(changesOf(en, "A night obby with a dragon"))).toMatchObject({
    time: "night",
    dragon: true,
  });
  expect(compose(changesOf(en, "Turn the sea red"))).toMatchObject({ sea: "#ff4b4b" });
  expect(compose(changesOf(en, "make the platforms ice"))).toMatchObject({ bridge: "#9fe4ff" });
  const fr = game("fr");
  expect(changesOf(fr, "Mets l’écharpe en bleu")).toMatchObject([
    { key: "scarf", label: "Écharpe bleue" },
  ]);
  expect(changesOf(fr, "Des plateformes rouges")).toMatchObject([
    { key: "bridge", label: "Plateformes rouges" },
  ]);
  expect(compose(changesOf(fr, "Un coucher de soleil"))).toMatchObject({ time: "sunset" });
});

it("builds the words it does not know out of blocks", () => {
  expect(changesOf(game("en"), "Add a spaghetti")).toMatchObject([
    { key: "sign", set: { sign: "SPAGHETTI" } },
  ]);
  expect(changesOf(game("fr"), "Ajoute une girafe")).toMatchObject([
    { key: "sign", set: { sign: "GIRAFE" } },
  ]);
});

it("replaces, removes and undoes changes", () => {
  const page = game("en");
  let changes: Change[] = [];
  const ask = (sentence: string) => {
    changes = merge(changes, page.parse(sentence));
    return changes.map(({ label }) => label);
  };
  expect(ask("Make it night")).toEqual(["Night"]);
  expect(ask("Make it sunset")).toEqual(["Sunset"]);
  expect(ask("Add a duck")).toEqual(["Sunset", "A pet duck"]);
  expect(ask("Remove the sunset")).toEqual(["A pet duck"]);
  expect(ask("Undo")).toEqual([]);
  ask("Add a dragon");
  expect(ask("Start over")).toEqual([]);
});
