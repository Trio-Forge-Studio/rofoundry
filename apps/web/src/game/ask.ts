import { BASE, type GameState } from "./state.ts";

/** One thing a request changed: what it sets, its name in the list, and what the game answers. */
export interface Change {
  key: keyof GameState;
  label: string;
  set: Partial<GameState>;
  reply: string;
  /** What a play test reports about it. */
  saw: string;
}

export type Answer =
  | { kind: "changes"; changes: Change[]; reply: string }
  | { kind: "remove"; keys: (keyof GameState)[]; reply: string }
  | { kind: "undo" | "clear"; reply: string };

/** Every change the page's small game knows, in the order a sentence is searched for them. */
const CHANGES = {
  night: { time: "night" },
  sunset: { time: "sunset" },
  day: { time: "day" },
  dragon: { dragon: true },
  gravity: { gravity: 0.34 },
  fast: { speed: 1.55 },
  slow: { speed: 0.6 },
  giant: { size: 2.1 },
  tiny: { size: 0.55 },
  kart: { ride: "kart" },
  duck: { pet: true },
  friends: { friends: true },
  trees: { trees: true },
  crown: { hat: "crown" },
  pizza: { rain: "pizza" },
  donuts: { rain: "donut" },
  snow: { rain: "flake" },
  stars: { rain: "star" },
  hearts: { rain: "heart" },
  crystals: { gems: true },
  fireworks: { fireworks: true },
  hard: { hard: true },
  rainbow: { bridge: "rainbow" },
  water: { sea: "#3f9dff" },
  slime: { sea: "#5fd35a" },
  lava: { sea: "#ff6a2b" },
  ice: { bridge: "#9fe4ff" },
} as const satisfies Record<string, Partial<GameState>>;
type ChangeId = keyof typeof CHANGES;

export type Paintable = "scarf" | "sea" | "bridge";

/** How one language asks for things. Patterns run on lower-case text without accents. */
export interface Vocabulary {
  changes: Record<ChangeId, { match: RegExp; label: string; reply: string; saw: string }>;
  colors: readonly { match: RegExp; hex: string; name: string }[];
  things: Record<Paintable, RegExp>;
  /** The answer when a thing takes a colour, such as "The sea is red." */
  painted: (thing: Paintable, color: string) => { label: string; reply: string };
  clear: RegExp;
  undo: RegExp;
  remove: RegExp;
  /** Opening words that say nothing about the thing asked for, such as "add a". */
  filler: RegExp;
  quote: (words: string) => string;
  replies: {
    cleared: string;
    undone: string;
    removed: string;
    removedLast: string;
    several: (count: number) => string;
    unknown: string;
    signSeen: string;
  };
}

const ids = Object.keys(CHANGES).filter((id): id is ChangeId => id in CHANGES);
// Materials recolour the sea or the platforms. A colour named in the same sentence wins over them.
const materials: readonly ChangeId[] = ["water", "slime", "lava", "ice"];

export const compose = (changes: readonly Change[]): GameState =>
  Object.assign({}, BASE, ...changes.map((change) => change.set));

/** Lower case, without accents or apostrophes, so one plain pattern matches every spelling. */
export const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replaceAll("œ", "oe")
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[’']/g, " ")} `;

function firstKey(set: Partial<GameState>): keyof GameState {
  const key = Object.keys(set).find((name): name is keyof GameState => name in BASE);
  return key ?? "sign";
}

function known(id: ChangeId, words: Vocabulary): Change {
  const set = CHANGES[id];
  const { label, reply, saw } = words.changes[id];
  return { key: firstKey(set), label, set, reply, saw };
}

function findChanges(text: string, words: Vocabulary): Change[] {
  const found = new Map<keyof GameState, Change>();
  const add = (change: Change) => {
    if (!found.has(change.key)) found.set(change.key, change);
  };
  const matches = (id: ChangeId) => words.changes[id].match.test(text);
  const rules = ids.filter((id) => !materials.includes(id) && matches(id));
  const color = words.colors.find(({ match }) => match.test(text));
  const things: readonly Paintable[] = ["scarf", "sea", "bridge"];
  const thing = things.find((name) => words.things[name].test(text));
  if (color && (thing || !rules.length)) {
    const key = thing ?? "bridge";
    const { label, reply } = words.painted(key, color.name);
    add({ key, label, reply, set: { [key]: color.hex }, saw: reply.replace(/\.$/, "") });
  } else {
    const material = materials.find(matches);
    if (material) add(known(material, words));
  }
  for (const id of rules) add(known(id, words));
  return [...found.values()];
}

// Nothing in this small game matches, so it builds the visitor's own words out of blocks.
function spell(text: string, words: Vocabulary): Change {
  const sign =
    text
      .replaceAll(/[^\p{L}\p{N} !?.,'’&+-]/gu, "")
      .replace(words.filler, "")
      .trim()
      .slice(0, 22)
      .toUpperCase() || "OK";
  const short = sign.length > 14 ? `${sign.slice(0, 13)}…` : sign;
  const { unknown, signSeen } = words.replies;
  return { key: "sign", label: words.quote(short), set: { sign }, reply: unknown, saw: signSeen };
}

/** The colour a sentence names, as CSS writes it. */
export const colorIn = (sentence: string, words: Vocabulary) =>
  words.colors.find(({ match }) => match.test(plain(sentence)))?.hex;

/** Turns a sentence into changes to the game. */
export function parse(sentence: string, words: Vocabulary): Answer {
  const text = plain(sentence);
  const { replies } = words;
  if (words.clear.test(text)) return { kind: "clear", reply: replies.cleared };
  if (words.undo.test(text)) return { kind: "undo", reply: replies.undone };
  const changes = findChanges(text, words);
  if (words.remove.test(text))
    return changes.length
      ? { kind: "remove", keys: changes.map(({ key }) => key), reply: replies.removed }
      : { kind: "undo", reply: replies.removedLast };
  const [first, ...more] = changes;
  if (!first) {
    const sign = spell(sentence.trim(), words);
    return { kind: "changes", changes: [sign], reply: sign.reply };
  }
  const reply = more.length ? replies.several(changes.length) : first.reply;
  return { kind: "changes", changes, reply };
}

export const includes = (changes: readonly Change[], { key, label }: Change) =>
  changes.some((change) => change.key === key && change.label === label);

/** Whether two lists of changes make the same game, in whatever order they came. */
export const sameGame = (a: readonly Change[], b: readonly Change[]) =>
  JSON.stringify(compose(a)) === JSON.stringify(compose(b));

export function merge(changes: readonly Change[], answer: Answer): Change[] {
  switch (answer.kind) {
    case "clear":
      return [];
    case "undo":
      return changes.slice(0, -1);
    case "remove":
      return changes.filter(({ key }) => !answer.keys.includes(key));
  }
  return [
    ...changes.filter(({ key }) => !answer.changes.some((next) => next.key === key)),
    ...answer.changes,
  ];
}
