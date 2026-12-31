import { useGame, useGameState, View } from "@/components/home/context";
import { sameGame } from "@/game/ask";

export function Publish() {
  const game = useGame();
  const { publish } = game.text;
  const changes = useGameState((state) => state.changes);
  const live = useGameState((state) => state.live);
  const version = useGameState((state) => state.version);
  const split = useGameState((state) => state.split);
  const approving = useGameState((state) => state.approving);
  const published = sameGame(changes, live);
  const added = changes
    .filter(({ key, label }) => !live.some((other) => other.key === key && other.label === label))
    .map(({ label }) => label);
  const removed = live
    .filter(({ key }) => !changes.some((change) => change.key === key))
    .map(({ label }) => publish.without(label));
  const summary = published
    ? version > 1
      ? publish.published
      : publish.same
    : publish.changes(version + 1, [...added, ...removed].join(", "));
  const askAgain = () => {
    game.touch();
    scrollTo({ top: 0 });
    document.getElementById("ask")?.focus({ preventScroll: true });
  };
  return (
    <section className="publish" id="publish" data-stage aria-labelledby="publish-title">
      <div className="head">
        <h2 id="publish-title">{publish.title}</h2>
        <p>{publish.body}</p>
      </div>
      <div className="split" data-published={published || undefined}>
        <View name="split" />
        <div className="side side-live">
          <b>{publish.live}</b>
          <span>{publish.version(version)}</span>
        </div>
        <div className="side side-update">
          <b>{published ? publish.live : publish.update}</b>
          <span>{publish.version(published ? version : version + 1)}</span>
        </div>
        <div className="divider">
          <input
            type="range"
            min="4"
            max="96"
            aria-label={publish.compare}
            value={split * 100}
            onChange={(event) => game.set({ split: Number(event.target.value) / 100 })}
          />
        </div>
        <div className="gate">
          <span>{summary}</span>
          <button
            type="button"
            className="key key-pink key-big"
            disabled={approving}
            onClick={() => (published ? askAgain() : void game.approve())}
          >
            {published ? (version > 1 ? publish.next : publish.ask) : publish.approve(version + 1)}
          </button>
        </div>
      </div>
    </section>
  );
}
