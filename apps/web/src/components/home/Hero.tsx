import { ArrowUpIcon, PlayIcon, XIcon } from "lucide-react";

import { useGame, useGameState, View } from "@/components/home/context";
import { Coin } from "@/components/home/Score";
import { FRIENDS } from "@/game/state";

export function Hero() {
  const game = useGame();
  const { hero } = game.text;
  const live = useGameState(({ picture }) => picture !== "off");
  return (
    <section className="hero" data-stage aria-labelledby="hero-title">
      <View name="hero" label={hero.picture} />
      <div className="hero-copy">
        <h1 id="hero-title">{hero.title}</h1>
        <p>{hero.body}</p>
        {live && (
          <button
            type="button"
            className="key"
            onClick={() => {
              game.touch();
              scrollTo({ top: 0 });
              game.play(true);
            }}
          >
            <PlayIcon aria-hidden="true" fill="currentColor" />
            {hero.play}
          </button>
        )}
      </div>
      <Hud />
      <Players />
      <div className="console">
        <Lines />
        <div className="hints" role="group" aria-label={hero.hints}>
          {hero.hint.map((hint) => (
            <button
              key={hint}
              type="button"
              onClick={() => {
                game.touch();
                void game.ask(hint);
              }}
            >
              {hint}
            </button>
          ))}
        </div>
        <Composer />
      </div>
    </section>
  );
}

function Composer() {
  const game = useGame();
  const { hero } = game.text;
  const draft = useGameState((state) => state.draft);
  const changes = useGameState((state) => state.changes);
  const touch = () => {
    game.touch();
  };
  return (
    <form
      className="composer"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        touch();
        const request = draft;
        game.set({ draft: "" });
        void game.ask(request);
      }}
    >
      <input
        id="ask"
        type="text"
        maxLength={90}
        aria-label={hero.ask}
        placeholder={hero.placeholder}
        enterKeyHint="send"
        value={draft}
        onFocus={touch}
        onChange={(event) => {
          touch();
          game.set({ draft: event.target.value });
        }}
      />
      <button className="key key-pink key-square" type="submit" aria-label={hero.send}>
        <ArrowUpIcon aria-hidden="true" />
      </button>
      {changes.length > 0 && (
        <div className="kept">
          {changes.map(({ key, label }) => (
            <button
              key={key + label}
              type="button"
              aria-label={hero.remove(label)}
              onClick={() => game.remove(key)}
            >
              {label}
              <XIcon aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

function Lines() {
  const lines = useGameState((state) => state.lines);
  return (
    <div className="talkback" aria-live="polite">
      {lines.map(({ id, who, text }) => (
        <p key={id} className={who}>
          {text}
        </p>
      ))}
    </div>
  );
}

/** What a player sees while they play: the score, the keys and the way out. */
function Hud() {
  const game = useGame();
  const { play } = game.text;
  const playing = useGameState((state) => state.playing);
  const coins = useGameState((state) => state.coins);
  const distance = useGameState((state) => state.distance);
  if (!playing) return null;
  return (
    <div className="hud">
      <span className="hud-number">
        <Coin />
        {coins}
      </span>
      <span className="hud-number">{play.distance(distance)}</span>
      <span className="hud-tip">
        <kbd>{play.jumpKey}</kbd> {play.jump}
      </span>
      <span className="hud-tip hud-touch">{play.tap}</span>
      <button type="button" className="key" autoFocus onClick={() => game.play(false)}>
        {play.stop} <kbd>{play.stopKey}</kbd>
      </button>
    </div>
  );
}

function Players() {
  const { play } = useGame().text;
  const stage = useGameState((state) => state.stage);
  const coins = useGameState((state) => state.coins);
  const friends = useGameState(({ changes }) => changes.some(({ key }) => key === "friends"));
  const rows = [
    { name: play.you, stage, coins },
    ...(friends ? FRIENDS : []).map((name, index) => ({
      name,
      stage: Math.max(1, stage - (index > 1 ? 1 : 0)),
      coins: Math.max(0, coins - 2 - index * 3),
    })),
  ];
  return (
    <table className="players" aria-hidden="true">
      <thead>
        <tr>
          <th>{play.players}</th>
          <th>{play.stage}</th>
          <th>{play.coins}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <td>{row.name}</td>
            <td>{row.stage}</td>
            <td>{row.coins}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
