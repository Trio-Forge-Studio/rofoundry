import { cva } from "class-variance-authority";

/** The popup of a Base UI menu, context menu, combobox or popover. */
export const popupVariants = cva("dropdown-glass text-sm outline-none", {
  variants: {
    padding: {
      menu: "min-w-40 rounded-lg p-1",
      panel: "rounded-xl p-3",
      none: "rounded-xl",
    },
  },
  defaultVariants: { padding: "menu" },
});

/** An item of one of those popups. */
export const menuItemVariants = cva(
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none select-none data-disabled:cursor-default data-disabled:opacity-50 data-highlighted:bg-raised",
  {
    variants: {
      tone: { neutral: "data-highlighted:text-raised-ink", danger: "text-danger" },
    },
    defaultVariants: { tone: "neutral" },
  },
);
