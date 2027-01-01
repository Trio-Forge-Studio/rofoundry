import { Dialog } from "@base-ui/react/dialog";
import { ChevronLeft, ChevronRight, X } from "./icons.tsx";
import { useRef, type ComponentProps, type ReactNode } from "react";

import { useMessages } from "./i18n/runtime.ts";
import { IconButton, iconButtonVariants } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Backdrop } from "./ui/dialog.tsx";

/** The image that the viewer shows. */
export function ViewedImage(props: ComponentProps<"img">) {
  return (
    <img
      className="max-h-full min-h-0 max-w-full rounded-lg object-contain shadow-2xl shadow-black/65"
      {...props}
    />
  );
}

/** Takes the place of an image that loads or that is gone. `className` sets its size. */
export function MissingImage({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "grid place-content-center place-items-center gap-1 p-2 text-center text-xs text-muted",
        className,
      )}
      {...props}
    />
  );
}
/** For a `MissingImage` in the viewer. */
export const viewedMissing =
  "h-48 max-h-full min-h-0 w-64 max-w-full rounded-lg bg-panel shadow-2xl shadow-black/65";

/** Shows one image of a set at full size. The arrow keys move through the set. */
export function ImageViewer({
  name,
  index,
  count,
  onIndex,
  dismiss,
  children,
}: {
  readonly name: string;
  readonly index: number;
  readonly count: number;
  readonly onIndex: (index: number) => void;
  readonly dismiss: () => void;
  readonly children: ReactNode;
}) {
  const t = useMessages().workspace;
  const close = useRef<HTMLButtonElement>(null);
  const move = (step: number) => onIndex((index + step + count) % count);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && dismiss()}>
      <Dialog.Portal>
        <Backdrop />
        <Dialog.Popup
          className="fixed inset-0 z-50 grid grid-rows-[minmax(0,1fr)_auto] place-items-center gap-3 px-12 pt-15 pb-5 outline-none"
          aria-label={name}
          initialFocus={close}
          onClick={(event) => event.target === event.currentTarget && dismiss()}
          onKeyDown={(event) => {
            if (count < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
            event.preventDefault();
            move(event.key === "ArrowLeft" ? -1 : 1);
          }}
        >
          {children}
          <div className="surface-glass flex max-w-full items-center gap-1.5 rounded-xl border border-ink/10 py-1 pr-1.5 pl-3">
            {count > 1 && (
              <IconButton type="button" aria-label={t.previousImage} onClick={() => move(-1)}>
                <ChevronLeft size={16} />
              </IconButton>
            )}
            <Dialog.Title className="min-w-0 truncate text-sm">
              {count > 1 ? t.imagePosition(name, index + 1, count) : name}
            </Dialog.Title>
            {count > 1 && (
              <IconButton type="button" aria-label={t.nextImage} onClick={() => move(1)}>
                <ChevronRight size={16} />
              </IconButton>
            )}
            <Dialog.Close ref={close} className={iconButtonVariants()} aria-label={t.close}>
              <X size={16} />
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
