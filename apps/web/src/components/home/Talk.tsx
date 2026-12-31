import { useEffect, useRef } from "react";

import { useGame, useGameState, View } from "@/components/home/context";
import { compose, type Change } from "@/game/ask";
import { FRIENDS, type GameState } from "@/game/state";

type Icon = "world" | "team" | "player" | "light" | "part" | "value";
type Service = "Workspace" | "Players" | "Lighting" | "StarterPlayer";

const rains = {
  pizza: "PizzaRain",
  donut: "DonutRain",
  flake: "Snow",
  star: "StarRain",
  heart: "HeartRain",
};

/** Where Roblox Studio would list a change, under its own names. */
function placeOf({ key }: Change, state: GameState): [Service, string, Icon] {
  const clock = { night: 0, sunset: 18, day: 14 };
  const places: Record<keyof GameState, [Service, string, Icon]> = {
    time: ["Lighting", `ClockTime = ${clock[state.time]}`, "value"],
    gravity: ["Workspace", "Gravity = 67", "value"],
    speed: ["StarterPlayer", `WalkSpeed = ${state.speed > 1 ? 25 : 10}`, "value"],
    size: ["Players", `Scale = ${state.size}`, "value"],
    ride: ["Workspace", "Kart", "part"],
    dragon: ["Workspace", "Dragon", "part"],
    pet: ["Workspace", "Duck", "part"],
    friends: ["Players", FRIENDS.join(", "), "player"],
    trees: ["Workspace", "Pines", "part"],
    hat: ["Players", "Crown", "part"],
    rain: ["Workspace", state.rain ? rains[state.rain] : "Rain", "part"],
    gems: ["Workspace", "Crystals", "part"],
    bridge: ["Workspace", "Platforms.Color", "value"],
    scarf: ["Players", "Scarf.Color", "value"],
    sea: ["Workspace", "Sea.Color", "value"],
    sign: ["Workspace", "Words", "part"],
    fireworks: ["Workspace", "Fireworks", "part"],
    hard: ["Workspace", "Platforms.Gap = 5", "value"],
  };
  return places[key];
}

const services: readonly { name: Service; icon: Icon; children: readonly [string, Icon][] }[] = [
  {
    name: "Workspace",
    icon: "world",
    children: [
      ["Platforms", "part"],
      ["Checkpoints", "part"],
      ["Coins", "part"],
    ],
  },
  { name: "Players", icon: "team", children: [] },
  { name: "Lighting", icon: "light", children: [] },
  { name: "StarterPlayer", icon: "player", children: [] },
];

function Explorer() {
  const { talk } = useGame().text;
  const changes = useGameState((state) => state.changes);
  const state = compose(changes);
  const added = changes.map((change) => placeOf(change, state));
  return (
    <div className="explorer" role="img" aria-label={talk.explorerLabel}>
      <p>{talk.explorer}</p>
      <ul>
        {services.map(({ name, icon, children }) => (
          <li key={name}>
            <span className="service">
              <i className={icon} />
              {name}
            </span>
            {children.map(([child, childIcon]) => (
              <span key={child}>
                <i className={childIcon} />
                {child}
              </span>
            ))}
            {added
              .filter(([service]) => service === name)
              .map(([, child, childIcon]) => (
                <span key={child} className="added">
                  <i className={childIcon} />
                  {child}
                </span>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Heard() {
  const bubble = useGameState((state) => state.bubble);
  const talking = useGameState((state) => state.talking);
  const heard = useGameState((state) => state.heard);
  return (
    <div className="heard" data-on={bubble || undefined} aria-live="polite">
      <span className="wave" data-on={talking || undefined} aria-hidden="true">
        {Array.from({ length: 9 }, (_, index) => (
          <i key={index} style={{ animationDelay: `${index * -0.17}s` }} />
        ))}
      </span>
      {heard}
    </div>
  );
}

export function Talk() {
  const game = useGame();
  const { talk } = game.text;
  const board = useRef<HTMLDivElement>(null);
  const talking = useGameState((state) => state.talking);
  const empty = useGameState(({ changes }) => !changes.length);
  useEffect(() => {
    if (!board.current) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Waits a moment, so a visitor who only scrolls past does not set it off.
    const seen = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (!entry?.isIntersecting) return;
        timer = setTimeout(() => {
          seen.disconnect();
          void game.demonstrateTalk();
        }, 700);
      },
      { threshold: 0.75 },
    );
    seen.observe(board.current);
    return () => {
      clearTimeout(timer);
      seen.disconnect();
    };
  }, [game]);
  const press = (on: boolean) => {
    if (on) game.touch();
    void game.talk(on);
  };
  return (
    <section className="desk" id="talk" data-stage aria-labelledby="talk-title">
      <div className="screen">
        <View name="desk" />
        <div className="desk-copy">
          <h2 id="talk-title">{talk.title}</h2>
          <p>{talk.body}</p>
        </div>
        <Heard />
      </div>
      <Explorer />
      <div className="board" ref={board}>
        <button
          type="button"
          className="cap"
          disabled={empty}
          onClick={() => {
            game.touch();
            void game.ask(talk.undoRequest);
          }}
        >
          <span>{talk.undoKey}</span>
          <b>{talk.undo}</b>
        </button>
        <button type="button" className="cap" onClick={() => game.engine?.jump()}>
          <span>{talk.jumpKey}</span>
          <b>{talk.jump}</b>
        </button>
        <button
          type="button"
          className="cap cap-talk"
          data-down={talking || undefined}
          onPointerDown={(event) => {
            if (event.button) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            press(true);
          }}
          onPointerUp={() => press(false)}
          onPointerCancel={() => press(false)}
          onBlur={() => press(false)}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.code !== "Space" && event.code !== "Enter") return;
            event.preventDefault();
            if (!event.repeat) press(true);
          }}
          onKeyUp={(event) => {
            if (event.code !== "Space" && event.code !== "Enter") return;
            event.preventDefault();
            press(false);
          }}
        >
          <span>{talk.talkKey}</span>
          <b>{talk.talk}</b>
          <small>{talk.sample}</small>
        </button>
      </div>
    </section>
  );
}
