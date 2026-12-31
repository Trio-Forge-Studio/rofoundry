import type { Locale, Messages } from "@/i18n";
import {
  colorIn,
  compose,
  includes,
  merge,
  parse,
  sameGame,
  type Answer,
  type Change,
  type Vocabulary,
} from "./ask.ts";
import { en } from "./ask.en.ts";
import { fr } from "./ask.fr.ts";
import type { EngineControls } from "./engine.ts";
import type { GameState } from "./state.ts";

const vocabularies: Record<Locale, Vocabulary> = { en, fr };

export const benchModes = ["model", "icon", "thumb", "anim", "effect", "sound"] as const;
export type BenchMode = (typeof benchModes)[number];
export type ModelName = keyof Messages["home"]["make"]["models"];
export type ClipName = keyof Messages["home"]["make"]["clips"];
export type EffectName = keyof Messages["home"]["make"]["effects"];
export type SoundName = keyof Messages["home"]["make"]["sounds"];
/** The three copies of the game, each trying another idea. */
export const copyNames = ["copy0", "copy1", "copy2"] as const;
export type CopyName = (typeof copyNames)[number];
export type ViewName = "hero" | "desk" | CopyName | "bench" | "device" | "split" | "price" | "end";

export interface PageState {
  /** The 3D pictures: still loading, running, or impossible in this browser. */
  picture: "loading" | "live" | "off";
  changes: readonly Change[];
  live: readonly Change[];
  version: number;
  /** What was last said and answered, above the hero's input. */
  lines: readonly { id: number; who: "me" | "it"; text: string }[];
  draft: string;
  heard: string;
  talking: boolean;
  bubble: boolean;
  /** The headline makes room for the visitor's words in blocks. */
  reading: boolean;
  playing: boolean;
  coins: number;
  distance: number;
  stage: number;
  bench: BenchMode;
  model: ModelName;
  clip: ClipName;
  clipRunning: boolean;
  effect: EffectName;
  /** Where the live game ends and the update starts, from 0 to 1. */
  split: number;
  approving: boolean;
  testing: boolean;
  tested: boolean;
  shots: readonly (string | null)[];
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const noShots = [null, null, null, null];

/**
 * The game the home page is about. Every section shows and changes this one game. React draws the
 * page from `state`, and the 3D engine, which loads later, follows the same state.
 */
export class Game {
  state: PageState = {
    picture: "loading",
    changes: [],
    live: [],
    version: 1,
    lines: [],
    draft: "",
    heard: "",
    talking: false,
    bubble: false,
    reading: false,
    playing: false,
    coins: 0,
    distance: 0,
    stage: 1,
    bench: "model",
    model: "kart",
    clip: "run",
    clipRunning: true,
    effect: "sparks",
    split: 0,
    approving: false,
    testing: false,
    tested: false,
    shots: noShots,
  };
  /** The visitor prefers no motion: pictures change only when the game does. */
  still = false;
  /** The visitor did something, so the page stops showing itself off. */
  touched = false;
  engine: EngineControls | null = null;
  readonly views = new Map<ViewName, HTMLCanvasElement>();
  readonly film: (HTMLCanvasElement | null)[] = [null, null, null, null];

  readonly text: Messages["home"];
  /** The price of the license, as the page's language writes it. */
  readonly price: string;
  readonly #words: Vocabulary;
  readonly ideas: readonly Change[];
  #listeners = new Set<() => void>();
  #lineId = 0;
  #phrase = 0;
  #talk = 0;
  #timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(locale: Locale, text: Messages["home"], price: string) {
    this.text = text;
    this.price = price;
    this.#words = vocabularies[locale];
    this.ideas = text.ideas.asks.flatMap((ask) => {
      const answer = this.parse(ask);
      return answer.kind === "changes" ? answer.changes.slice(0, 1) : [];
    });
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  set(patch: Partial<PageState>) {
    const keys = Object.keys(patch).filter((key): key is keyof PageState => key in this.state);
    if (keys.every((key) => patch[key] === this.state[key])) return;
    this.state = { ...this.state, ...patch };
    for (const listener of this.#listeners) listener();
  }

  /** Runs `action` later. A second call with the same name replaces the first. */
  #later(name: string, ms: number, action: () => void) {
    clearTimeout(this.#timers.get(name));
    this.#timers.set(name, setTimeout(action, ms));
  }

  parse(sentence: string): Answer {
    return parse(sentence, this.#words);
  }

  colorIn(sentence: string) {
    return colorIn(sentence, this.#words);
  }

  touch() {
    this.touched = true;
  }

  prefer({ still }: { still: boolean }) {
    this.still = still;
  }

  /** Hands the page to the 3D engine, or tells it to do without. */
  connect(engine: EngineControls | null) {
    this.engine = engine;
    this.set({ picture: engine ? "live" : "off" });
  }

  apply(answer: Answer) {
    const changes = merge(this.state.changes, answer);
    // The slider opens on the difference and closes once the live game is the same again.
    const wasSame = sameGame(this.state.changes, this.state.live);
    const same = sameGame(changes, this.state.live);
    this.set({ changes, ...(same ? { split: 0 } : wasSame ? { split: 0.5 } : {}) });
  }

  toggle(change: Change) {
    this.apply(
      includes(this.state.changes, change)
        ? { kind: "remove", keys: [change.key], reply: "" }
        : { kind: "changes", changes: [change], reply: "" },
    );
  }

  remove(key: keyof GameState) {
    this.apply({ kind: "remove", keys: [key], reply: "" });
  }

  /** The state of one of the three copies: the game so far plus the idea it tries. */
  copyState(index: number): GameState {
    const idea = this.ideas[index];
    const others = this.state.changes.filter(
      ({ key }) => key !== "friends" && !this.ideas.some((other) => other.key === key),
    );
    return compose(idea ? [...others, idea] : others);
  }

  #say(who: "me" | "it", text: string) {
    const line = { id: ++this.#lineId, who, text };
    this.set({ lines: [...this.state.lines, line].slice(-2) });
    this.#later("lines", 9000, () => this.set({ lines: [] }));
  }

  async ask(request: string) {
    const sentence = request.trim();
    if (!sentence) return;
    this.set({ lines: [] });
    // The request shows in a bubble over the character, or in the chat without a character.
    if (this.engine) this.engine.say(sentence);
    else this.#say("me", sentence);
    const answer = this.parse(sentence);
    if (!this.still) await wait(420);
    this.apply(answer);
    const spelled = answer.kind === "changes" && answer.changes.some(({ key }) => key === "sign");
    this.set({ reading: spelled && !this.still });
    if (spelled) this.#later("reading", 7500, () => this.set({ reading: false }));
    this.#say("it", this.state.picture === "off" ? this.text.hero.still : answer.reply);
  }

  /** The page makes the first request itself, unless the visitor is quicker. */
  async introduce(signal: AbortSignal) {
    const { first } = this.text.hero;
    if (this.still || this.state.picture === "off") return this.apply(this.parse(first));
    await wait(2400);
    for (let end = 1; end <= first.length; end++) {
      if (signal.aborted) return;
      if (this.touched) {
        if (this.state.draft === first.slice(0, end - 1)) this.set({ draft: "" });
        return;
      }
      if (scrollY > innerHeight * 0.6) {
        this.set({ draft: "" });
        return this.apply(this.parse(first));
      }
      this.set({ draft: first.slice(0, end) });
      // oxlint-disable-next-line eslint/no-await-in-loop -- One letter after the other.
      await wait(62);
    }
    await wait(380);
    if (signal.aborted || this.touched) return;
    this.set({ draft: "" });
    await this.ask(first);
  }

  async talk(on: boolean) {
    const { phrases } = this.text.talk;
    const phrase = phrases[this.#phrase % phrases.length] ?? "";
    if (on) {
      if (this.state.talking) return;
      const turn = ++this.#talk;
      clearTimeout(this.#timers.get("bubble"));
      this.set({ talking: true, bubble: true, heard: "" });
      for (const word of phrase.split(" ")) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- One word after the other.
        await wait(this.still ? 60 : 210);
        if (turn !== this.#talk) return;
        this.set({ heard: `${this.state.heard} ${word}`.trim() });
      }
      return;
    }
    if (!this.state.talking) return;
    this.#talk++;
    this.#phrase++;
    this.set({ talking: false, heard: phrase });
    this.#later("bubble", 2900, () => this.set({ bubble: false }));
    await wait(260);
    await this.ask(phrase);
  }

  /** Shows the talk key off once, when it first comes on screen. */
  async demonstrateTalk() {
    if (this.still || this.state.picture !== "live") return;
    const { talking, changes } = this.state;
    if (talking || this.#phrase || changes.some(({ key }) => key === "time")) return;
    const turn = this.#talk + 1;
    void this.talk(true);
    await wait(1250);
    if (this.#talk === turn) void this.talk(false);
  }

  play(on: boolean) {
    if (on === this.state.playing || !this.engine) return;
    this.set({ playing: on, coins: 0, distance: 0 });
    this.engine.play(on);
  }

  /** Plays the visitor's own game and photographs what it checks. */
  async test() {
    const { engine } = this;
    if (this.state.testing || !engine) return;
    this.set({ testing: true, tested: true, shots: noShots });
    const { gap, others } = this.text.test;
    const seen = this.state.changes
      .toReversed()
      .slice(0, 3)
      .map(
        (change) =>
          ({ caption: change.saw, moment: change.key === "dragon" ? "dragon" : "any" }) as const,
      );
    const usual = (["check", "bar", "any"] as const).map((moment, index) => ({
      caption: others[index] ?? "",
      moment,
    }));
    const plan = [{ caption: gap, moment: "gap" } as const, ...seen, ...usual].slice(0, 4);
    for (const [index, { caption, moment }] of plan.entries()) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- One picture after the other.
      if (!this.still) await wait(index ? 850 : 300);
      const canvas = this.film[index];
      // oxlint-disable-next-line eslint/no-await-in-loop -- One picture after the other.
      if (canvas) await engine.photograph(canvas, index, moment);
      this.set({ shots: this.state.shots.map((shot, at) => (at === index ? caption : shot)) });
    }
    this.set({ testing: false });
  }

  async approve() {
    this.set({ approving: true, split: 0 });
    if (!this.still) await wait(750);
    this.set({ live: this.state.changes, version: this.state.version + 1, approving: false });
    this.engine?.celebrate();
  }

  dispose() {
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
    this.#talk++;
    this.engine = null;
  }
}
