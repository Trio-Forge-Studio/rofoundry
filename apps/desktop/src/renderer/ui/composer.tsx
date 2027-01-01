import type { ComponentProps } from "react";

/**
 * The frame of the composer: a card for the message on a tray for its settings. The layout follows
 * Refurnish's composer (MIT, github.com/maria-rcks/refurnish). Its sizes are whole pixels, so that
 * the icons and the text line up. The prompt editor reads the custom properties.
 */
export function ComposerFrame(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="thread-composer"
      className="composer-glass min-w-0 rounded-[16px] bg-linear-to-r from-current/4 to-current/4 text-ink [--button:round(2.125rem,1px)] [--tall-top:3px] [--text-side:round(0.6rem,1px)] data-dropping:outline-3 data-dropping:outline-ember/22 chat-compact:rounded-[13px] chat-compact:[--button:round(1.875rem,1px)] chat-compact:[--tall-top:2px] chat-compact:[--text-side:round(0.467rem,1px)]"
      {...props}
    />
  );
}

/** Three columns: the attach button, the text and the other buttons. `data-tall` adds a row. */
export function ComposerCard(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-card"
      className="group/card -m-px grid grid-cols-[auto_minmax(0,1fr)_auto] items-end rounded-[inherit] border border-edge bg-composer p-[8px] has-[.cm-focused]:border-ember data-tall:gap-y-[4px] chat-compact:px-[6px] chat-compact:py-[5px] [@media(prefers-reduced-transparency:reduce)]:bg-input"
      {...props}
    />
  );
}

/** The buttons at the end of the card, in a capsule that ends where the labels of the tray do. */
export function ComposerActions(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-actions"
      className="col-start-3 row-start-1 pr-[7px] group-data-tall/card:row-start-2 chat-compact:pr-[5px]"
    >
      <div className="flex rounded-xl bg-current/7 chat-compact:rounded-lg" {...props} />
    </div>
  );
}

export function ComposerTray(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-tray"
      className="@container flex h-[36px] items-center px-[8px] chat-compact:px-[4px]"
      {...props}
    />
  );
}
