import { Input as InputPrimitive } from "@base-ui/react/input";

import { cn } from "@/lib/utils";

function Input({ className, ...props }: InputPrimitive.Props) {
  return (
    <InputPrimitive
      data-slot="input"
      className={cn(
        "w-full min-w-0 rounded-md border border-input bg-card px-[0.85rem] py-[0.7rem] text-base font-medium text-foreground placeholder:text-muted-foreground focus-visible:outline-offset-0 disabled:opacity-50 aria-invalid:border-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
