import { CheckIcon } from "lucide-react";

import { useGame, useGameState, View } from "@/components/home/context";
import { includes } from "@/game/ask";
import { copyNames } from "@/game/game";

const agents = ["Claude Code", "Codex", "Claude Code"];

export function Ideas() {
  const game = useGame();
  const { ideas } = game.text;
  const changes = useGameState((state) => state.changes);
  return (
    <section className="ideas" id="ideas" data-stage aria-labelledby="ideas-title">
      <div className="head">
        <h2 id="ideas-title">{ideas.title}</h2>
        <p>{ideas.body}</p>
      </div>
      <div className="copies">
        {copyNames.map((view, index) => {
          const ask = ideas.asks[index] ?? "";
          const change = game.ideas[index];
          const kept = change ? includes(changes, change) : false;
          return (
            <article key={view} className="copy">
              <View name={view} />
              <p className="copy-ask" id={`${view}-ask`}>
                <small>{agents[index]}</small>
                {ask}
              </p>
              <button
                type="button"
                className="key"
                aria-pressed={kept}
                aria-describedby={`${view}-ask`}
                onClick={() => change && game.toggle(change)}
              >
                {kept && <CheckIcon aria-hidden="true" />}
                {kept ? ideas.kept : ideas.keep}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
