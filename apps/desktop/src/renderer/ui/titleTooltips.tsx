import { useEffect, useState } from "react";
import { Tooltip, TooltipContent, type TooltipAnchor, type TooltipSide } from "./tooltip.tsx";

const delay = 300;
/** Beyond this height, "below the element" is too far from the pointer. */
const tallElement = 64;

type Shown = { label: string; side: TooltipSide; anchor: TooltipAnchor };

/**
 * Shows every `title` attribute in the app's tooltip instead of Chromium's.
 *
 * Chromium has no switch for its own tooltip, but it shows none for an empty title. So the title
 * under the pointer is blanked, and put back when the pointer leaves. The tooltip opens below the
 * element, or to its right inside a `data-tooltip-side="right"`.
 */
export function TitleTooltips() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let held: { element: Element; title: string } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pointer = { x: 0, y: 0 };

    const hide = () => {
      clearTimeout(timer);
      setOpen(false);
    };
    const release = () => {
      hide();
      observer.disconnect();
      // A null title means that React removed it during the hover.
      if (held?.element.getAttribute("title") === "") {
        held.element.setAttribute("title", held.title);
      }
      held = null;
    };
    // React writes a title that changes during the hover, such as Mute to Unmute.
    const observer = new MutationObserver(() => {
      if (!held) return;
      const title = held.element.getAttribute("title");
      if (title === null) {
        release();
      } else if (title) {
        held.title = title;
        held.element.setAttribute("title", "");
        setShown((current) => current && { ...current, label: title });
      }
    });
    const show = () => {
      if (!held?.element.isConnected) return;
      const { element, title } = held;
      const point = new DOMRect(pointer.x, pointer.y + 12, 0, 0);
      const tall = element.getBoundingClientRect().height > tallElement;
      setShown({
        label: title,
        side: element.closest('[data-tooltip-side="right"]') ? "right" : "bottom",
        anchor: tall ? { getBoundingClientRect: () => point } : element,
      });
      setOpen(true);
    };
    const track = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pointer = { x: event.clientX, y: event.clientY };
      const element = event.target instanceof Element ? event.target.closest("[title]") : null;
      if (element === (held?.element ?? null)) return;
      release();
      const title = element?.getAttribute("title");
      if (!element || !title) return;
      held = { element, title };
      element.setAttribute("title", "");
      observer.observe(element, { attributeFilter: ["title"] });
      if (event.buttons === 0) timer = setTimeout(show, delay);
    };

    const page = document.documentElement;
    document.addEventListener("pointerover", track);
    document.addEventListener("pointermove", track);
    page.addEventListener("pointerleave", release);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    return () => {
      release();
      document.removeEventListener("pointerover", track);
      document.removeEventListener("pointermove", track);
      page.removeEventListener("pointerleave", release);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
    };
  }, []);

  return (
    <Tooltip open={open} onOpenChange={setOpen} disableHoverablePopup>
      {shown && (
        <TooltipContent side={shown.side} anchor={shown.anchor}>
          <span className="line-clamp-12 wrap-anywhere whitespace-pre-line">{shown.label}</span>
        </TooltipContent>
      )}
    </Tooltip>
  );
}
