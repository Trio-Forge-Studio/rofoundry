import { cva } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

/**
 * An entry of the project rail, a button or a Base UI tab. It marks itself with `aria-pressed` or
 * `data-current`. In a compact window only the icon shows, so give the entry a `title`.
 */
export const railButtonVariants = cva(
  "relative flex min-h-14.5 w-full cursor-pointer flex-col items-center justify-center gap-1.25 rounded-xl text-2xs leading-[1.35] font-bold tracking-tight hover:bg-current/10 aria-pressed:bg-selection aria-pressed:text-selection-ink aria-pressed:shadow-[0_3px_0_color-mix(in_srgb,var(--color-ember)_62%,black)] data-[current=true]:bg-selection data-[current=true]:text-selection-ink data-[current=true]:shadow-[0_3px_0_color-mix(in_srgb,var(--color-ember)_62%,black)] compact:min-h-11 [&_svg]:size-6 aria-pressed:[&_svg]:text-mark data-[current=true]:[&_svg]:text-mark",
);

export function RailButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button data-slot="rail-button" className={cn(railButtonVariants(), className)} {...props} />
  );
}
