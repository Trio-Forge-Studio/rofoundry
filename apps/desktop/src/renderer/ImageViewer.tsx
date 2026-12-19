import { Dialog } from "@base-ui/react/dialog";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { useMessages } from "./i18n/runtime.ts";
import { Backdrop } from "./ui/backdrop.tsx";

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
          className="image-viewer"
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
          <div className="image-viewer-bar surface-glass">
            {count > 1 && (
              <button
                type="button"
                className="icon"
                aria-label={t.previousImage}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={16} />
              </button>
            )}
            <Dialog.Title className="min-w-0 truncate text-sm">
              {count > 1 ? t.imagePosition(name, index + 1, count) : name}
            </Dialog.Title>
            {count > 1 && (
              <button
                type="button"
                className="icon"
                aria-label={t.nextImage}
                onClick={() => move(1)}
              >
                <ChevronRight size={16} />
              </button>
            )}
            <Dialog.Close ref={close} className="icon" aria-label={t.close}>
              <X size={16} />
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
