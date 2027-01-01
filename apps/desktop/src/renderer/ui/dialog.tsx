import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { useLayoutEffect } from "react";

import { dimCaption } from "../appearance.ts";
import { X } from "../icons.tsx";
import { iconButtonVariants } from "./button.tsx";
import { cn } from "./cn.ts";

export function Backdrop({ forceRender = false }: { readonly forceRender?: boolean }) {
  useLayoutEffect(dimCaption, []);
  return (
    <DialogPrimitive.Backdrop
      forceRender={forceRender}
      className="fixed inset-0 bg-canvas/60 backdrop-blur-xs dark:bg-canvas/64"
    />
  );
}

const popupVariants = cva(
  "dialog-glass fixed top-1/2 left-1/2 -translate-1/2 rounded-3xl text-sm text-ink outline-none",
  {
    variants: {
      size: {
        sm: "max-h-[90vh] w-lg max-w-[94vw] overflow-y-auto",
        md: "max-h-[90vh] w-xl max-w-[94vw] overflow-y-auto",
        /** The caller sets the width and the height, and scrolls its own content. */
        custom: "flex overflow-hidden",
      },
      surface: {
        glass: "",
        /** Hides what is behind, for a dialog that shows the colors of the theme. */
        solid: "bg-canvas backdrop-filter-none",
      },
    },
    defaultVariants: { size: "sm" },
  },
);

/** The panel of a dialog, in the middle of the window. Put it after a `Backdrop`. */
export function DialogPopup({
  size,
  surface,
  className,
  ...props
}: Omit<DialogPrimitive.Popup.Props, "className"> &
  VariantProps<typeof popupVariants> & {
    className?: string | undefined;
    ref?: React.Ref<HTMLDivElement> | undefined;
  }) {
  return (
    <DialogPrimitive.Popup
      data-slot="dialog"
      className={cn(popupVariants({ size, surface }), className)}
      {...props}
    />
  );
}

export function DialogClose({
  label,
  className,
  disabled,
}: {
  label: string;
  className?: string;
  disabled?: boolean | undefined;
}) {
  return (
    <DialogPrimitive.Close
      data-action="close"
      className={cn(iconButtonVariants(), className)}
      aria-label={label}
      disabled={disabled}
    >
      <X size={16} />
    </DialogPrimitive.Close>
  );
}
