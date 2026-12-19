import { ContextMenu } from "@base-ui/react/context-menu";
import { Copy } from "lucide-react";
import type { ReactNode } from "react";

import { webAddress } from "../shared/links.ts";
import { useMessages } from "./i18n/runtime.ts";

const trimmed = (address: string) => {
  let href = address;
  while (
    /[.,;:!?]$/.test(href) ||
    (href.endsWith(")") && href.split("(").length < href.split(")").length)
  )
    href = href.slice(0, -1);
  return href;
};

/** The web addresses in plain text, without the punctuation of the sentence around them. */
export function webLinkMatches(text: string) {
  return Array.from(text.matchAll(/https?:\/\/[^\s<>"'`]+/gi)).flatMap((match) => {
    const href = trimmed(match[0]);
    return webAddress(href) ? [{ index: match.index, href }] : [];
  });
}

/**
 * True when a link's text holds a web address that does not show the host the browser will open.
 * Characters that take no room are dropped first: a reader cannot see them, and they would hide
 * the address from this test.
 */
function misnames(text: string, address: string) {
  const name = text.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\s]/gu, "").toLowerCase();
  // With the spaces gone, an address ends where the next one starts.
  const addresses = /(?:https?:\/\/(?:www\.)?|www\.)(?:(?!https?:\/\/|www\.)[^<>"'`])+/g;
  const named = Array.from(name.matchAll(addresses), ([match]) =>
    webAddress(match.startsWith("www.") ? "http://" + trimmed(match) : trimmed(match)),
  );
  const { host, hostname } = new URL(address);
  return (
    named.length > 0 &&
    (named.some((url) => !url || new URL(url).host !== host) || !name.includes(hostname))
  );
}

/**
 * A link to a web page. The main process opens it in the browser, so the window stays on the hub.
 * An address the main process would refuse stays plain text. `text` is what the link reads as, when
 * its content is more than a string.
 */
export function WebLink({
  href,
  text,
  className = "text-mark underline underline-offset-2",
  children,
}: {
  href: string;
  text?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useMessages().threads;
  const address = webAddress(href);
  const name = text ?? (typeof children === "string" ? children : href);
  if (!address) return <>{children ?? name}</>;
  const real = misnames(name, address);
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={<a href={address} target="_blank" rel="noreferrer" />}
        className={className}
        title={real || webAddress(name.trim()) === address ? undefined : address}
        // Chromium saves a link on Alt+click by itself, which would skip the main process.
        onClick={(event) => {
          if (event.altKey) event.preventDefault();
        }}
      >
        {real ? address : (children ?? name)}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="isolate z-50">
          <ContextMenu.Popup className="dropdown-glass min-w-40 rounded-lg p-1 text-[13px] outline-none">
            <ContextMenu.Item
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none select-none data-highlighted:bg-raised data-highlighted:text-raised-ink"
              onClick={() => void navigator.clipboard.writeText(address).catch(() => undefined)}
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
