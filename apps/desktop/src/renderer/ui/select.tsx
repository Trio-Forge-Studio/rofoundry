import { Select as SelectPrimitive } from "@base-ui/react/select";
import type { ReactNode } from "react";
import { Check, ChevronDown } from "../icons.tsx";
import { cn } from "./cn.ts";
import { menuItemVariants, popupVariants } from "./menu.tsx";

type SelectProps<T extends string> = {
  label: string;
  value: T;
  items: { value: T; label: ReactNode }[];
  onValueChange: (value: T) => void;
  disabled?: boolean;
  variant?: "default" | "ghost";
  /** Lets the trigger grow to 20rem, for long values such as device names. */
  wide?: boolean;
};

export function Select<T extends string>({
  label,
  value,
  items,
  onValueChange,
  disabled,
  variant = "default",
  wide = false,
}: SelectProps<T>) {
  return (
    <SelectPrimitive.Root<T>
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        data-variant={variant}
        aria-label={label}
        className={cn(
          "flex h-8 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border text-sm font-medium whitespace-nowrap text-panel-ink hover:bg-raised hover:text-raised-ink data-popup-open:bg-raised",
          wide ? "max-w-80" : "max-w-60",
          variant === "ghost" ? "border-transparent px-1.5" : "border-edge bg-panel px-2.5",
        )}
      >
        <SelectPrimitive.Value className="truncate" />
        <SelectPrimitive.Icon render={<ChevronDown size={14} className="text-muted" />} />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          alignItemWithTrigger={false}
          align="start"
          sideOffset={5}
          className="isolate z-50"
        >
          <SelectPrimitive.Popup
            data-slot="select-content"
            className={cn(
              popupVariants(),
              "max-h-(--available-height) min-w-[max(10rem,var(--anchor-width))] overflow-y-auto",
            )}
          >
            <SelectPrimitive.List>
              {items.map((item) => (
                <SelectPrimitive.Item
                  data-slot="select-item"
                  key={item.value}
                  value={item.value}
                  className={cn(menuItemVariants(), "relative pr-8")}
                >
                  <SelectPrimitive.ItemText className="max-w-80 truncate">
                    {item.label}
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-2 text-panel-ink">
                    <Check size={14} />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
