import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

/** For what is not a `<button>`: a link, or the trigger or close part of a Base UI component. */
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap select-none",
  {
    variants: {
      variant: {
        /** The one action that the screen is about. */
        primary:
          "bg-action font-bold text-on-action shadow-action not-disabled:hover:brightness-110 not-disabled:active:translate-y-0.5 not-disabled:active:shadow-none",
        secondary:
          "bg-raised font-bold text-raised-ink shadow-control not-disabled:active:translate-y-0.5 not-disabled:active:shadow-none",
        /** Opens a destructive flow. `destructive` confirms it. */
        "secondary-danger":
          "bg-raised font-bold text-danger shadow-control not-disabled:active:translate-y-0.5 not-disabled:active:shadow-none",
        destructive:
          "bg-danger font-bold text-canvas shadow-lift not-disabled:hover:brightness-110 not-disabled:active:translate-y-0.5 not-disabled:active:shadow-none",
        /** For toolbars and rows. It takes the selection color while pressed. */
        ghost:
          "text-muted not-disabled:not-aria-pressed:hover:bg-current/10 not-disabled:not-aria-pressed:hover:text-ink aria-pressed:bg-selection aria-pressed:text-selection-ink",
        /** A toolbar button that stands out, such as an active filter. */
        tinted: "bg-ember/15 text-ink not-disabled:not-aria-pressed:hover:bg-ember/25",
        "ghost-accent": "text-ember not-disabled:not-aria-pressed:hover:bg-current/10",
        /** A quiet filled button for a floating surface, such as the pill or the model picker. */
        soft: "bg-current/9 not-disabled:not-aria-pressed:hover:bg-current/15 aria-pressed:bg-selection aria-pressed:text-selection-ink",
        /** A setting in the tray under the composer. A label there wears it too, without the hover. */
        tray: "text-current/68 enabled:hover:bg-current/9 enabled:hover:text-current enabled:aria-expanded:bg-current/9 enabled:aria-expanded:text-current",
        outline:
          "border border-edge bg-panel text-panel-ink not-disabled:not-aria-pressed:hover:bg-raised not-disabled:not-aria-pressed:hover:text-raised-ink aria-expanded:bg-ember/14 aria-expanded:text-accent aria-pressed:bg-selection aria-pressed:text-selection-ink",
        /** Puts an item aside. It turns green once it is kept. */
        keep: "border border-edge bg-panel text-panel-muted not-disabled:not-aria-pressed:hover:bg-raised not-disabled:not-aria-pressed:hover:text-raised-ink aria-pressed:border-success/30 aria-pressed:bg-success-panel aria-pressed:text-success-ink",
        /** A choice of a toolbar that lies on a panel. */
        tab: "text-panel-muted not-disabled:not-aria-pressed:hover:bg-raised not-disabled:not-aria-pressed:hover:text-raised-ink aria-pressed:bg-panel-ink/8 aria-pressed:text-panel-ink aria-pressed:*:[svg]:text-accent",
        /** A link inside secondary text. */
        "link-muted":
          "text-muted underline-offset-2 not-disabled:not-aria-pressed:hover:text-ink not-disabled:hover:underline",
        link: "text-ink underline underline-offset-2 not-disabled:not-aria-pressed:hover:text-ember",
      },
      size: {
        xs: "min-h-6 gap-1 px-1.5 text-xs",
        sm: "min-h-7 gap-1.5 px-2 py-1 text-sm",
        md: "min-h-8 gap-2 px-3 py-1.5",
        /** Whole pixels, and a label cut to its capitals, so they sit in the middle of the icons. */
        tray: "h-[26px] gap-[6px] px-[7px] text-xs *:[span]:py-[5px] *:[span]:[text-box:trim-both_cap_alphabetic]",
        /** Takes the text size and the place of the words around it. */
        inline: "gap-1",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

/** Submits its form unless `type` says otherwise, like a `<button>`. */
export function Button({ variant, size, className, ...props }: ButtonProps) {
  return (
    <button
      data-slot="button"
      data-variant={variant ?? "secondary"}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export const iconButtonVariants = cva(
  "grid shrink-0 place-items-center text-muted not-disabled:not-aria-pressed:hover:bg-line not-disabled:not-aria-pressed:hover:text-ink",
  {
    variants: {
      tone: {
        neutral: "aria-pressed:bg-selection aria-pressed:text-selection-ink",
        accent: "aria-pressed:text-ember",
        danger: "not-disabled:not-aria-pressed:hover:text-danger",
        warning: "text-warning",
        /** The one action of a player. */
        primary:
          "bg-action text-on-action shadow-action not-disabled:not-aria-pressed:hover:bg-action not-disabled:not-aria-pressed:hover:text-on-action not-disabled:hover:brightness-110 not-disabled:active:translate-y-0.5 not-disabled:active:shadow-none",
        solid:
          "bg-panel-ink text-panel shadow-lift not-disabled:not-aria-pressed:hover:bg-panel-ink not-disabled:not-aria-pressed:hover:text-panel not-disabled:hover:brightness-110",
        outline:
          "border border-edge bg-panel text-panel-muted not-disabled:not-aria-pressed:hover:bg-raised not-disabled:not-aria-pressed:hover:text-raised-ink",
        /** Like the `keep` button. */
        keep: "border border-edge bg-panel text-panel-muted not-disabled:not-aria-pressed:hover:bg-raised not-disabled:not-aria-pressed:hover:text-raised-ink aria-pressed:border-success/30 aria-pressed:bg-success-panel aria-pressed:text-success-ink",
        /** For the tools of the composer. It shades any surface, and glows while pressed. */
        soft: "text-current/68 not-disabled:not-aria-pressed:hover:bg-current/9 not-disabled:not-aria-pressed:hover:text-current aria-pressed:bg-ember/14 aria-pressed:text-ember",
        /** Sends what the user wrote. The clear border sets it in from the edge of its capsule. */
        send: "border-2 border-transparent bg-ember bg-clip-padding text-on-ember not-disabled:not-aria-pressed:hover:bg-ember not-disabled:not-aria-pressed:hover:text-on-ember not-disabled:hover:brightness-110",
        /** Takes the place of `send` while the agent works. */
        stop: "border-2 border-transparent bg-danger bg-clip-padding text-canvas not-disabled:not-aria-pressed:hover:bg-danger not-disabled:not-aria-pressed:hover:text-canvas not-disabled:hover:brightness-110",
        /** For the tools over a 3D view. */
        tool: "text-panel-ink not-disabled:not-aria-pressed:hover:bg-raised not-disabled:not-aria-pressed:hover:text-panel-ink aria-pressed:bg-panel-ink aria-pressed:text-panel",
      },
      size: {
        xs: "size-5 rounded-xs",
        sm: "size-6 rounded-sm",
        md: "size-7 rounded-md",
        lg: "size-8.5 rounded-md",
        xl: "size-11 rounded-xl",
        /** As large as the composer sets `--button`. */
        composer: "size-(--button) rounded-xl chat-compact:rounded-lg",
      },
      shape: { square: "", round: "rounded-full" },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

/** A button with only an icon. Give it an `aria-label`, or a `title` that also shows as a tooltip. */
export function IconButton({
  tone,
  size,
  shape,
  className,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof iconButtonVariants>) {
  return (
    <button
      data-slot="icon-button"
      className={cn(iconButtonVariants({ tone, size, shape }), className)}
      {...props}
    />
  );
}

/**
 * A clickable card, tile, swatch or row whose look belongs to its feature. It brings no style of its
 * own. For an action with a label or an icon, use `Button` or `IconButton`.
 */
export function Pressable(props: ComponentProps<"button">) {
  return <button data-slot="pressable" {...props} />;
}
