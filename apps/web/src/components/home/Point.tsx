import { ArrowUpIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { useGame, useGameState, View } from "@/components/home/context";
import { Coin } from "@/components/home/Score";
import { plain } from "@/game/ask";

const devices = ["desktop", "tablet", "phone"] as const;
type Device = (typeof devices)[number];
const controls = ["coins", "shop", "boost", "jump"] as const;
type Control = (typeof controls)[number];
const quickNotes = ["bigger", "pink", "rounder", "middle"] as const;

/** How a control looks after the notes on it. Places are in percent of the screen. */
interface Look {
  x: number;
  y: number;
  scale: number;
  color: string;
  radius: number;
}
const looks: Record<Control, Look> = {
  coins: { x: 4, y: 5, scale: 1, color: "#fff", radius: 12 },
  shop: { x: 96, y: 5, scale: 1, color: "#fff", radius: 12 },
  boost: { x: 4, y: 22, scale: 1, color: "#fff", radius: 12 },
  jump: { x: 94, y: 95, scale: 1, color: "#fff", radius: 50 },
};

// What a note can say, in English or French, and what it does to the control.
const notes: readonly [RegExp, (look: Look) => Partial<Look>][] = [
  [/\b(big|larg|huge|grand|gros)/, ({ scale }) => ({ scale: Math.min(1.9, scale + 0.3) })],
  [/\b(small|tiny|petit)/, ({ scale }) => ({ scale: Math.max(0.6, scale - 0.2) })],
  [/\b(round|circle|pill|rond|cercle)/, () => ({ radius: 50 })],
  [/\b(square|sharp|carre)/, () => ({ radius: 3 })],
  [/\b(left|gauche)\b/, () => ({ x: 4 })],
  [/\b(right|droite)\b/, () => ({ x: 96 })],
  [/\b(middle|center|centre|milieu)\b/, () => ({ x: 50 })],
  [/\b(top|up|higher|haut)\b/, () => ({ y: 20 })],
  [/\b(bottom|down|lower|bas)\b/, () => ({ y: 94 })],
];

/** What a note changes. Undefined when it names nothing that can change. */
function follow(look: Look, note: string, color: string | undefined): Look | undefined {
  const text = plain(note);
  const found = notes.filter(([match]) => match.test(text));
  if (!found.length && !color) return undefined;
  return Object.assign({}, look, color && { color }, ...found.map(([, change]) => change(look)));
}

export function Point() {
  const game = useGame();
  const { point } = game.text;
  const coins = useGameState((state) => state.coins);
  const [device, setDevice] = useState<Device>("phone");
  const [styles, setStyles] = useState(looks);
  const [pins, setPins] = useState<readonly Control[]>(["jump"]);
  const [target, setTarget] = useState<Control>("jump");
  const [note, setNote] = useState("");
  const [answer, setAnswer] = useState("");
  const send = (request: string) => {
    if (!request.trim()) return;
    const next = follow(styles[target], request, game.colorIn(request));
    if (next) setStyles({ ...styles, [target]: next });
    setAnswer(next ? point.done : point.unknown);
    setNote("");
  };
  return (
    <section className="point" id="point" data-stage aria-labelledby="point-title">
      <div className="point-side">
        <h2 id="point-title">{point.title}</h2>
        <div className="segments" role="group" aria-label={point.screen}>
          {devices.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === device}
              onClick={() => setDevice(name)}
            >
              {point.devices[name]}
            </button>
          ))}
        </div>
        <form
          className="note"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            send(note);
          }}
        >
          <p>
            <i>{pins.indexOf(target) + 1}</i>
            <b>{point.controls[target]}</b>
          </p>
          <div className="quick">
            {quickNotes.map((name) => (
              <button key={name} type="button" onClick={() => send(point.quick[name])}>
                {point.quick[name]}
              </button>
            ))}
          </div>
          <div className="note-row">
            <input
              type="text"
              maxLength={60}
              aria-label={point.note}
              placeholder={point.notePlaceholder}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <button className="key key-pink key-square" type="submit" aria-label={point.send}>
              <ArrowUpIcon aria-hidden="true" />
            </button>
          </div>
          <p className="note-answer" aria-live="polite">
            {answer}
          </p>
        </form>
      </div>
      <div className="easel">
        <div className="device" data-device={device}>
          <View name="device" />
          <div className="device-screen">
            {controls.map((name) => {
              const { x, y, scale, color, radius } = styles[name];
              const pin = pins.indexOf(name) + 1;
              const look: CSSProperties & Record<`--${string}`, string | number> = {
                "--x": x,
                "--y": y,
                "--scale": scale,
                "--color": color,
                "--corner": `${radius}px`,
              };
              return (
                <button
                  key={name}
                  type="button"
                  className="control"
                  data-control={name}
                  data-pin={pin || undefined}
                  aria-label={
                    name === "coins" ? `${point.controls.coins} ${coins}` : point.controls[name]
                  }
                  aria-pressed={name === target}
                  style={look}
                  onClick={() => {
                    setTarget(name);
                    if (!pin) setPins([...pins, name]);
                    setAnswer("");
                  }}
                >
                  {name === "coins" ? (
                    <>
                      <Coin />
                      {coins}
                    </>
                  ) : (
                    point.controls[name]
                  )}
                </button>
              );
            })}
            <i className="stick" aria-hidden="true" />
          </div>
        </div>
      </div>
    </section>
  );
}
