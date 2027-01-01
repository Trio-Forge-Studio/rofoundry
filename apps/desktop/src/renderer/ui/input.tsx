import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";

import { Search } from "../icons.tsx";
import { cn } from "./cn.ts";

/** For the input part of a Base UI component. */
export const inputVariants = cva("min-w-0 flex-1 placeholder:text-muted", {
  variants: {
    variant: {
      default:
        "rounded-md border border-edge bg-input text-ink aria-invalid:border-danger focus:outline-2 focus:outline-offset-2 focus:outline-mark",
      /** For a field inside a box that draws the border and the focus itself. */
      bare: "border-0 bg-transparent p-0 text-inherit outline-none",
      /** For the search of a sidebar, with an icon over its left side. */
      sidebar:
        "rounded-lg border-0 bg-transparent py-1 pr-2 pl-8 font-medium text-sidebar-ink placeholder:text-sidebar-muted focus:bg-sidebar-ink/5 focus:outline-2 focus:outline-offset-0 focus:outline-mark",
      /** An invisible one that covers what its parent draws, such as a color swatch. */
      overlay: "absolute inset-0 m-0 size-full cursor-pointer p-0 opacity-0",
    },
    size: { sm: "", md: "" },
    /** For code, such as a color or an expression. */
    mono: { true: "font-mono" },
  },
  compoundVariants: [
    { variant: "default", size: "sm", className: "px-2 py-1 text-sm" },
    { variant: "default", size: "md", className: "px-3 py-2" },
  ],
  defaultVariants: { variant: "default", size: "md" },
});

type Variants = VariantProps<typeof inputVariants>;

export function Input({
  variant,
  size,
  mono,
  className,
  ...props
}: Omit<ComponentProps<"input">, "size"> & Variants) {
  return (
    <input
      data-slot="input"
      className={cn(inputVariants({ variant, size, mono }), className)}
      {...props}
    />
  );
}

export function Textarea({
  variant,
  size,
  className,
  ...props
}: ComponentProps<"textarea"> & Variants) {
  return (
    <textarea
      data-slot="textarea"
      className={cn("resize-none", inputVariants({ variant, size }), className)}
      {...props}
    />
  );
}

/** A search box. `className` places the box, and `trailing` holds what follows the text. */
export function SearchField({
  className,
  trailing,
  size = "sm",
  ...props
}: Omit<ComponentProps<"input">, "size" | "type"> & {
  trailing?: ReactNode;
  size?: "sm" | "md";
}) {
  return (
    <label
      data-slot="search-field"
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-md border border-edge bg-input px-2.5 text-muted focus-within:border-ember",
        size === "sm" ? "h-7.5 text-xs" : "h-9 text-sm",
        className,
      )}
    >
      <Search size={size === "sm" ? 14 : 16} />
      <Input
        type="search"
        variant="bare"
        className="text-ink [&::-webkit-search-cancel-button]:hidden"
        {...props}
      />
      {trailing}
    </label>
  );
}

export function Checkbox({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn("size-4 flex-none cursor-pointer accent-ember", className)}
      {...props}
    />
  );
}

/** A swatch that opens the color picker. */
export function ColorInput({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="color"
      data-slot="color-input"
      className={cn(
        "size-8 flex-none cursor-pointer rounded-md border border-edge bg-input p-0.5 [&::-webkit-color-swatch]:rounded-xs [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0",
        className,
      )}
      {...props}
    />
  );
}
