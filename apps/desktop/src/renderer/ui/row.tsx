import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

/** A full-width entry of a menu or a sidebar. `aria-current` marks the open one. */
export function Row({
  variant = "default",
  tone = "muted",
  className,
  ...props
}: ComponentProps<"button"> & {
  /** `sidebar` is for an entry on the sidebar color. */
  variant?: "default" | "sidebar";
  /** `ink` is for an entry that stands out in its list. */
  tone?: "muted" | "ink";
}) {
  return (
    <button
      data-slot="row"
      className={cn(
        "flex w-full items-center gap-2 rounded-md p-2 text-start hover:bg-raised hover:text-ink [&[aria-current]]:bg-selection [&[aria-current]]:text-selection-ink",
        tone === "ink" ? "text-ink" : "text-muted",
        variant === "sidebar" &&
          "rounded-lg px-2.5 py-1.5 font-medium text-sidebar-muted hover:bg-sidebar-ink/5 hover:text-sidebar-ink",
        className,
      )}
      {...props}
    />
  );
}
