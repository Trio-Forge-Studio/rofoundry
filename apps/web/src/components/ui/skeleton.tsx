import { cn } from "@/lib/utils";

/** A grey block in place of content that is still loading. A span, so it fits inside text. */
export function Skeleton({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("block rounded-md bg-white/6 motion-safe:animate-pulse", className)}
      {...props}
    />
  );
}
