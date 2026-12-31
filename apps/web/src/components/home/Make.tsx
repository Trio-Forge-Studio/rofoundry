import { PauseIcon, PlayIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { useGame, useGameState, View } from "@/components/home/context";
import kart from "@/game/images/kart.webp";
import pizzeria from "@/game/images/pizzeria.webp";
import { benchModes, type BenchMode, type ModelName, type SoundName } from "@/game/game";
import { drawSound, playSound } from "@/game/sounds";

const thumbs = { kart, pizzeria };
const keysOf = <Key extends string>(record: Record<Key, unknown>) =>
  Object.keys(record).filter((key): key is Key => key in record);

/** A row of keys, one of them pressed in. */
function Choice<Key extends string>({
  options,
  value,
  onPick,
}: {
  options: Record<Key, string>;
  value: Key;
  onPick: (key: Key) => void;
}) {
  return keysOf(options).map((key) => (
    <button
      key={key}
      type="button"
      className="key"
      aria-pressed={key === value}
      onClick={() => onPick(key)}
    >
      {options[key]}
    </button>
  ));
}

function ModelBar() {
  const game = useGame();
  const { make } = game.text;
  const model = useGameState((state) => state.model);
  const changes = useGameState((state) => state.changes);
  const wanted = game.parse(make.requests[model]);
  const added =
    wanted.kind === "changes" &&
    wanted.changes.every(({ label }) => changes.some((change) => change.label === label));
  return (
    <>
      <Choice<ModelName>
        options={make.models}
        value={model}
        onPick={(name) => game.set({ model: name })}
      />
      <button
        type="button"
        className="key key-pink"
        disabled={added}
        onClick={() => {
          game.touch();
          void game.ask(make.requests[model]);
        }}
      >
        {added ? make.added : make.add}
      </button>
    </>
  );
}

function ClipBar() {
  const game = useGame();
  const { make } = game.text;
  const clip = useGameState((state) => state.clip);
  const running = useGameState((state) => state.clipRunning);
  return (
    <>
      <Choice options={make.clips} value={clip} onPick={(name) => game.set({ clip: name })} />
      <button
        type="button"
        className="key key-pink key-square"
        aria-label={running ? make.pauseClip : make.playClip}
        onClick={() => game.set({ clipRunning: !running })}
      >
        {running ? (
          <PauseIcon aria-hidden="true" fill="currentColor" />
        ) : (
          <PlayIcon aria-hidden="true" fill="currentColor" />
        )}
      </button>
      <input
        id="timeline"
        className="timeline"
        type="range"
        min={0}
        max={1}
        step={0.001}
        defaultValue={0.12}
        aria-label={make.timeline}
        onInput={(event) => {
          game.set({ clipRunning: false });
          game.engine?.scrub(Number(event.currentTarget.value));
        }}
      />
    </>
  );
}

function EffectBar() {
  const game = useGame();
  const effect = useGameState((state) => state.effect);
  return (
    <Choice
      options={game.text.make.effects}
      value={effect}
      onPick={(name) => game.set({ effect: name })}
    />
  );
}

function SoundBar() {
  const { sounds } = useGame().text.make;
  return keysOf<SoundName>(sounds).map((name) => (
    <button key={name} type="button" className="key" onClick={() => playSound(name)}>
      {sounds[name]}
    </button>
  ));
}

/** Draws the sound bars where the 3D engine, which draws them otherwise, does not run. */
function useSoundWithoutEngine(bench: BenchMode) {
  const game = useGame();
  const off = useGameState(({ picture }) => picture === "off");
  useEffect(() => {
    const canvas = game.views.get("bench");
    const context = canvas?.getContext("2d");
    if (!off || bench !== "sound" || !canvas || !context) return undefined;
    const timer = setInterval(() => {
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
      drawSound(context, canvas.width, canvas.height, performance.now() / 1000);
    }, 40);
    return () => clearInterval(timer);
  }, [game, off, bench]);
}

export function Make() {
  const game = useGame();
  const { make } = game.text;
  const bench = useGameState((state) => state.bench);
  const off = useGameState(({ picture }) => picture === "off");
  const [thumb, setThumb] = useState<keyof typeof thumbs>("kart");
  const table = useRef<HTMLDivElement>(null);
  useSoundWithoutEngine(bench);
  const blank = off && bench !== "thumb" && bench !== "sound";
  const bars: Record<BenchMode, ReactNode> = {
    model: <ModelBar />,
    icon: <ModelBar />,
    thumb: <Choice options={make.thumbs} value={thumb} onPick={setThumb} />,
    anim: <ClipBar />,
    effect: <EffectBar />,
    sound: <SoundBar />,
  };
  return (
    <section className="make" id="make" data-stage aria-labelledby="make-title">
      <h2 className="sentence" id="make-title">
        {make.before}{" "}
        {benchModes.map((mode, index) => (
          <Fragment key={mode}>
            {index > 0 && index < benchModes.length && `${make.comma} `}
            <button
              type="button"
              aria-pressed={mode === bench}
              onClick={() => {
                game.set({ bench: mode });
                if (matchMedia("(max-width: 900px)").matches)
                  table.current?.scrollIntoView({ block: "center" });
              }}
            >
              {make.kinds[mode]}
            </button>
          </Fragment>
        ))}{" "}
        {make.and}
        {make.and.endsWith("’") ? "" : " "}
        <a href="#point">{make.interface}</a>.
      </h2>
      <div className="bench" data-mode={bench} ref={table}>
        <View name="bench" />
        {bench === "thumb" && (
          <div className="thumb">
            <img
              key={thumb}
              src={thumbs[thumb]}
              width="1672"
              height="941"
              alt={make.thumbAlts[thumb]}
            />
          </div>
        )}
        <p className="bench-note">{blank ? make.noPicture : make.notes[bench]}</p>
        {!blank && (
          <div className="bench-bar" key={bench}>
            {bars[bench]}
          </div>
        )}
      </div>
    </section>
  );
}
