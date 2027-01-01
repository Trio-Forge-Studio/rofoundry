import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

const variants = {
  track:
    "h-4 w-36 rounded-full disabled:cursor-default disabled:opacity-50 [&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--color-ember)_var(--filled),var(--color-edge)_var(--filled))] [&::-webkit-slider-thumb]:-mt-1.25 [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-ember [&::-webkit-slider-thumb]:bg-canvas",
  overlay:
    "absolute inset-0 z-1 size-full not-focus-visible:outline-none [&::-webkit-slider-thumb]:h-full [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none",
  timeline:
    "absolute inset-0 z-1 size-full not-focus-visible:outline-none disabled:cursor-default disabled:opacity-0 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-[16px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-sm [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_1px_4px_#0006,inset_0_0_0_1px_#0000001f]",
};

/**
 * A range input. `overlay` is an invisible one that covers a track drawn by its parent, such as a
 * waveform. `timeline` is the same with a visible thumb, 16px wide.
 */
export function Slider({
  variant = "track",
  value,
  min = 0,
  max = 100,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type" | "value" | "min" | "max" | "style"> & {
  variant?: keyof typeof variants;
  value: number;
  min?: number;
  max?: number;
}) {
  return (
    <input
      type="range"
      data-slot="slider"
      value={value}
      min={min}
      max={max}
      style={{ "--filled": `${((value - min) / (max - min || 1)) * 100}%` }}
      className={cn(
        "cursor-pointer appearance-none border-0 bg-transparent p-0",
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}
