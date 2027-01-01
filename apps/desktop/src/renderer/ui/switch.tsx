import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { cn } from "./cn.ts";

export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled,
  size = "md",
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (on: boolean) => void;
  disabled?: boolean | undefined;
  /** `sm` is for dense lists. */
  size?: "sm" | "md";
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      aria-label={label}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={cn(
        "flex shrink-0 cursor-pointer items-center rounded-full p-0.5 data-checked:bg-ember",
        size === "sm" ? "h-4 w-6.5 bg-line" : "h-4.5 w-7.5 bg-muted",
      )}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "block rounded-full motion-safe:transition-[translate,background-color] data-checked:bg-canvas",
          size === "sm"
            ? "size-3 bg-muted data-checked:translate-x-2.5"
            : "size-3.5 bg-canvas data-checked:translate-x-3",
        )}
      />
    </SwitchPrimitive.Root>
  );
}
