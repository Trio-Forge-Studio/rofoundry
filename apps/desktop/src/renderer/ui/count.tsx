import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

/** A small number next to a title or an icon. */
export function Count({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "action" }) {
  return (
    <span
      data-slot="count"
      className={cn(
        "inline-grid h-4.5 min-w-4.5 place-items-center rounded-xs px-1 text-2xs tabular-nums",
        tone === "action" ? "bg-action font-semibold text-on-action" : "bg-current/12",
        className,
      )}
      {...props}
    />
  );
}
