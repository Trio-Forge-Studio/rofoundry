import { CheckIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { useGame, useGameState } from "@/components/home/context";

const frames = [0, 1, 2, 3];

export function Test() {
  const game = useGame();
  const { test } = game.text;
  const film = useRef<HTMLOListElement>(null);
  const testing = useGameState((state) => state.testing);
  const tested = useGameState((state) => state.tested);
  const shots = useGameState((state) => state.shots);
  const picture = useGameState((state) => state.picture);
  useEffect(() => {
    if (picture !== "live" || !film.current) return undefined;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        if (!game.state.tested) void game.test();
      },
      { threshold: 0.45 },
    );
    seen.observe(film.current);
    return () => seen.disconnect();
  }, [game, picture]);
  const off = picture === "off";
  const captions = off ? [test.gap, ...test.others] : shots;
  return (
    <section className="test" id="test" data-stage aria-labelledby="test-title">
      <div className="head">
        <h2 id="test-title">{test.title}</h2>
        <p>{test.body}</p>
        {!off && (
          <button
            type="button"
            className="key"
            disabled={testing || picture !== "live"}
            onClick={() => void game.test()}
          >
            {testing ? test.running : tested ? test.again : test.run}
          </button>
        )}
      </div>
      <ol className="film" ref={film}>
        {frames.map((index) => (
          <li key={index} data-done={typeof captions[index] === "string" || undefined}>
            <canvas
              width="640"
              height="528"
              aria-hidden="true"
              ref={(canvas) => {
                game.film[index] = canvas;
              }}
            />
            <p>
              <CheckIcon aria-hidden="true" />
              {captions[index]}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
