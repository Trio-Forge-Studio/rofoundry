import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

/** A row of exclusive choices. Each `SegmentItem` says with `aria-pressed` whether it is the one. */
export function Segment({
  size = "sm",
  className,
  ...props
}: ComponentProps<"div"> & {
  /** `md` is for the main choice of a dialog. */
  size?: "sm" | "md";
}) {
  return (
    <div
      role="group"
      data-slot="segment"
      className={cn(
        "inline-flex shrink-0 items-center rounded-lg border border-line bg-panel p-0.5",
        size === "sm" ? "text-xs" : "text-sm *:py-1.5",
        className,
      )}
      {...props}
    />
  );
}

const pressed = {
  neutral: "aria-pressed:bg-raised aria-pressed:text-ink",
  accent: "aria-pressed:bg-ember/14 aria-pressed:text-accent",
  solid: "aria-pressed:bg-panel-ink aria-pressed:text-panel",
};

export function SegmentItem({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"button"> & { tone?: keyof typeof pressed }) {
  return (
    <button
      type="button"
      data-slot="segment-item"
      className={cn(
        "flex items-center justify-center gap-1.5 rounded-md px-3 py-1 font-medium text-muted hover:text-ink",
        pressed[tone],
        className,
      )}
      {...props}
    />
  );
}
