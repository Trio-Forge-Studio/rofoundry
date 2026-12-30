import type { ArtEntry } from "@rofoundry/contracts";
import { useState, type CSSProperties } from "react";
import { Pause, Play } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import type { Stage } from "./stage.ts";
import { usePlayback } from "./useStage.ts";

const speeds = [
  [0.25, "¼×"],
  [0.5, "½×"],
  [1, "1×"],
  [2, "2×"],
] as const;

export function Transport({
  stage,
  markers,
}: {
  stage: Stage | undefined;
  markers?: ArtEntry["markers"];
}) {
  const t = useMessages();
  const time = usePlayback(stage, (state) => state.time);
  const duration = usePlayback(stage, (state) => state.duration);
  const playing = usePlayback(stage, (state) => state.playing);
  const [speed, setSpeed] = useState(1);
  const seconds = (value: number) =>
    value.toLocaleString(t.tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const label = playing ? t.assets.pause : t.assets.play;
  const at = (value: number): CSSProperties & { "--at": number } => ({
    "--at": duration ? value / duration : 0,
  });
  return (
    <div className="art-transport" role="group" aria-label={t.art.playback}>
      <button
        type="button"
        className="art-play"
        disabled={!duration}
        aria-label={label}
        title={t.art.shortcut(label, t.art.space)}
        onClick={() => stage?.toggle()}
      >
        {playing ? <Pause size={18} filled /> : <Play size={18} filled />}
      </button>
      <div className="art-timeline" style={at(time)}>
        <input
          type="range"
          disabled={!duration}
          aria-label={t.art.timeline}
          aria-valuetext={t.assets.vfx.seconds(seconds(time))}
          min={0}
          max={duration || 1}
          step="any"
          value={time}
          onChange={(event) => stage?.seek(event.target.valueAsNumber)}
        />
        {duration > 0 &&
          markers?.map((marker) => (
            <button
              key={marker.name + marker.at}
              type="button"
              className="art-marker"
              style={at(marker.at)}
              title={`${marker.name} · ${t.assets.vfx.seconds(seconds(marker.at))}`}
              aria-label={`${marker.name} · ${t.assets.vfx.seconds(seconds(marker.at))}`}
              onClick={() => stage?.seek(marker.at)}
            />
          ))}
      </div>
      <span className="art-time">
        {seconds(time)} / {t.assets.vfx.seconds(seconds(duration))}
      </span>
      <div className="art-speeds" role="group" aria-label={t.art.speed}>
        {speeds.map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={speed === value}
            onClick={() => {
              setSpeed(value);
              stage?.speed(value);
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
