import type { ArtEntry } from "@rofoundry/contracts";
import { useState } from "react";
import { Pause, Play } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { IconButton, Pressable } from "../../ui/button.tsx";
import { Segment, SegmentItem } from "../../ui/segment.tsx";
import { Slider } from "../../ui/slider.tsx";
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
  const at = (value: number) => (duration ? value / duration : 0);
  return (
    <div className="flex items-center gap-3.5" role="group" aria-label={t.art.playback}>
      <IconButton
        type="button"
        tone="solid"
        size="xl"
        disabled={!duration}
        aria-label={label}
        title={t.art.shortcut(label, t.art.space)}
        onClick={() => stage?.toggle()}
      >
        {playing ? <Pause size={18} filled /> : <Play size={18} filled />}
      </IconButton>
      <div
        // The fill and the marks follow the center of the thumb, which is 16px wide.
        className="relative h-7 min-w-16 flex-1 before:absolute before:top-2.5 before:left-0 before:h-1.5 before:w-full before:rounded-full before:bg-panel-ink/15 after:absolute after:top-2.5 after:left-0 after:h-1.5 after:w-[calc(var(--at)*(100%-16px)+8px)] after:rounded-full after:bg-action"
        style={{ "--at": at(time) }}
      >
        <Slider
          variant="timeline"
          disabled={!duration}
          aria-label={t.art.timeline}
          aria-valuetext={t.assets.vfx.seconds(seconds(time))}
          max={duration || 1}
          step="any"
          value={time}
          onChange={(event) => stage?.seek(event.target.valueAsNumber)}
        />
        {duration > 0 &&
          markers?.map((marker) => (
            <Pressable
              key={marker.name + marker.at}
              type="button"
              className="absolute top-1/2 left-[calc(var(--at)*(100%-16px)+8px)] z-1 size-3.5 -translate-1/2 before:absolute before:inset-0.5 before:rotate-45 before:rounded-xs before:border-2 before:border-panel before:bg-panel-ink hover:before:bg-action"
              style={{ "--at": at(marker.at) }}
              title={`${marker.name} · ${t.assets.vfx.seconds(seconds(marker.at))}`}
              aria-label={`${marker.name} · ${t.assets.vfx.seconds(seconds(marker.at))}`}
              onClick={() => stage?.seek(marker.at)}
            />
          ))}
      </div>
      <span className="flex-none text-panel-muted tabular-nums @max-[780px]/library:hidden">
        {seconds(time)} / {t.assets.vfx.seconds(seconds(duration))}
      </span>
      <Segment aria-label={t.art.speed}>
        {speeds.map(([value, text]) => (
          <SegmentItem
            key={value}
            tone="solid"
            aria-pressed={speed === value}
            onClick={() => {
              setSpeed(value);
              stage?.speed(value);
            }}
          >
            {text}
          </SegmentItem>
        ))}
      </Segment>
    </div>
  );
}
