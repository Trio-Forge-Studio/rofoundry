import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva("text-[0.94rem] font-medium whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "text-muted-foreground",
      primary: "text-foreground",
      success: "text-success",
      danger: "text-destructive",
    },
  },
  defaultVariants: { tone: "neutral" },
});

/** A state in a word. Its colour repeats what the word says. */
function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge };
