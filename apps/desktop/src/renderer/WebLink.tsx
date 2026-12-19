import { ContextMenu } from "@base-ui/react/context-menu";
import { Copy } from "lucide-react";
import type { ReactNode } from "react";

import { useMessages } from "./i18n/runtime.ts";

export const isWebLink = (href: string) => /^https?:\/\//i.test(href);

/** The web addresses in plain text, without the punctuation of the sentence around them. */
export function webLinkMatches(text: string) {
  return Array.from(text.matchAll(/https?:\/\/[^\s<>"'`]+/gi), (match) => {
    let href = match[0];
    while (
      /[.,;:!?]$/.test(href) ||
      (href.endsWith(")") && href.split("(").length < href.split(")").length)
    )
      href = href.slice(0, -1);
    return { index: match.index, href };
  });
}

/** A link to a web page. The main process opens it in the browser, so the window stays on the hub. */
export function WebLink({
  href,
  className = "text-mark underline underline-offset-2",
  children = href,
}: {
  href: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useMessages().threads;
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={<a href={href} target="_blank" rel="noreferrer" />}
        className={className}
        title={children === href ? undefined : href}
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="isolate z-50">
          <ContextMenu.Popup className="dropdown-glass min-w-40 rounded-lg p-1 text-[13px] outline-none">
            <ContextMenu.Item
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none select-none data-highlighted:bg-raised data-highlighted:text-raised-ink"
              onClick={() => void navigator.clipboard.writeText(href).catch(() => undefined)}
            >
              <Copy size={14} />
              {t.copyLink}
            </ContextMenu.Item>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
