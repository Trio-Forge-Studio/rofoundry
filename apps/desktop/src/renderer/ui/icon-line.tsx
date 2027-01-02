import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

/**
 * One line of icons and text, as tall as its line height. Put each text in an `IconLineText`, and
 * move no icon by hand.
 */
export function IconLine({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="icon-line"
      className={cn("flex h-lh min-w-0 items-center gap-2", className)}
      {...props}
    />
  );
}

/**
 * A text of an `IconLine`, cut with an ellipsis when it is too long. Its box is only as tall as its
 * capitals, because a font does not put them in the middle of its line. So `items-center` centers
 * the letters that the user sees. The letters that go below the line still show. That takes
 * `overflow-x-clip`, which needs `min-w-0` to let a flex item shrink.
 */
export function IconLineText({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="icon-line-text"
      className={cn(
        "min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap [text-box:trim-both_cap_alphabetic]",
        className,
      )}
      {...props}
    />
  );
}
