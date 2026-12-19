import { LoaderCircleIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export function Spinner({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <p role="status" className={cn("flex min-h-24 items-center justify-center", className)}>
      <LoaderCircleIcon
        className="size-7 text-muted-foreground animate-spinner"
        aria-hidden="true"
      />
      <span className="sr-only">{label}</span>
    </p>
  );
}
