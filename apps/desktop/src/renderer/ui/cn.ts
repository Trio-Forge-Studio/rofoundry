import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Knows the theme's own shadows, so that `shadow-lift` replaces another shadow and not its color. */
const merge = extendTailwindMerge({
  extend: { theme: { shadow: ["lift", "control", "action", "key", "pill"] } },
});

/** Joins classes. A later class wins over an earlier one that sets the same thing. */
export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
