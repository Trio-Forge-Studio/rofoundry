import { ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { useGame, View } from "@/components/home/context";

export function End() {
  const game = useGame();
  const { end, hero } = game.text;
  const [request, setRequest] = useState("");
  return (
    <section className="end" data-stage aria-labelledby="end-title">
      <View name="end" label={end.picture} />
      <div className="end-copy">
        <h2 id="end-title">{end.title}</h2>
        <form
          className="composer"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            game.touch();
            const sentence = request || end.placeholder;
            setRequest("");
            scrollTo({ top: 0 });
            // Leaves time to scroll up, so the visitor sees the game change.
            setTimeout(() => void game.ask(sentence), game.still ? 0 : 1100);
          }}
        >
          <input
            type="text"
            maxLength={90}
            aria-labelledby="end-title"
            placeholder={end.placeholder}
            enterKeyHint="send"
            value={request}
            onChange={(event) => setRequest(event.target.value)}
          />
          <button className="key key-pink key-square" type="submit" aria-label={hero.send}>
            <ArrowUpIcon aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
}
