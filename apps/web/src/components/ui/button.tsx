import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// Links use `buttonVariants` on an `<a>`. `Button` is for actions.
const buttonVariants = cva(
  "cursor-pointer disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      // `key` and its variants are in styles.css.
      variant: {
        default: "key key-pink",
        secondary: "key",
        link: "inline-flex min-h-11 items-center justify-center gap-[0.5em] font-semibold hover:text-primary disabled:opacity-50 [&_svg:not([class*='size-'])]:size-[1.2em]",
        icon: "inline-flex items-center justify-center rounded-md hover:text-primary disabled:opacity-50 [&_svg:not([class*='size-'])]:size-[1.2em]",
      },
      size: {
        default: "",
        inline: "",
        icon: "size-11",
        sm: "min-h-9 px-3 py-1 text-sm",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
