import { cva } from "class-variance-authority";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useMessages } from "./i18n/runtime.ts";
import { ChevronDown, ChevronUp, X } from "./icons.tsx";
import { Button, IconButton, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Hint } from "./ui/tooltip.tsx";

/** What the pill can say, most pressing first. It shows one thing at a time. */
const order = [
  "permission",
  "voice",
  "subagent",
  "problem",
  "failed",
  "working",
  "finished",
  "notice",
] as const;

export interface PillFace {
  readonly kind: (typeof order)[number];
  /** A new key replaces the content, and closes the details the user had opened. */
  readonly key: string;
  readonly icon: ReactNode;
  readonly title?: string;
  /** Shown after the title and not announced, such as a running time. */
  readonly meta?: ReactNode;
  /** What the pill grows to show. A request opens on its own. */
  readonly detail?: ReactNode;
  readonly action?: { readonly label: string; readonly run: () => void };
  readonly dismiss?: () => void;
  /** Makes the whole pill a button, for a face without details. */
  readonly open?: () => void;
}

const faceVariants = cva(
  "flex min-h-8.5 items-center justify-center gap-2 px-3.5 py-1 leading-snug font-medium motion-safe:animate-pill-reveal [&>svg]:text-panel-muted",
  {
    variants: {
      tone: {
        neutral: "",
        warning: "[&>svg:first-child]:text-warning",
        success: "[&>svg:first-child]:text-success",
      },
      pressable: {
        true: "hover:bg-panel-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-ember",
      },
    },
  },
);

const EXIT_MS = 160;
const isRequest = ({ kind }: PillFace) => kind === "permission" || kind === "subagent";

/** The agent's state above the composer, and the place where the user answers it. */
export function StatusPill({ faces }: { readonly faces: readonly (PillFace | undefined)[] }) {
  const t = useMessages().workspace;
  const face = order.map((kind) => faces.find((one) => one?.kind === kind)).find(Boolean);
  // The last face stays a moment after its reason went, so the pill can leave with it.
  const [shown, setShown] = useState(face);
  if (face && face !== shown) setShown(face);
  // The user's choice holds while its face shows. A later request opens again.
  const [toggled, setToggled] = useState<{ key: string; open: boolean }>();
  if (toggled && face && face.key !== toggled.key) setToggled(undefined);
  useEffect(() => {
    if (face) return undefined;
    const timer = setTimeout(() => {
      setShown(undefined);
      setToggled(undefined);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [face]);
  const current = face ?? shown;
  const open =
    !!current?.detail && (toggled?.key === current.key ? toggled.open : isRequest(current));
  const voluntary = open && !isRequest(current);

  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const mounted = !!current;
  const request = !!face && isRequest(face);
  useLayoutEffect(() => {
    const outer = frame.current;
    const box = inner.current;
    if (!mounted || !outer || !box) return undefined;
    const chat = outer.closest<HTMLElement>('[data-slot="thread-chat"]');
    const fit = () => {
      outer.style.width = box.offsetWidth + "px";
      outer.style.height = box.offsetHeight + "px";
      // The user reads the end of the conversation to answer a request, so it moves above it.
      if (request) chat?.style.setProperty("--pill-room", box.offsetHeight + "px");
    };
    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(box);
    return () => {
      sizes.disconnect();
      chat?.style.removeProperty("--pill-room");
    };
  }, [mounted, request]);

  const close = useEffectEvent(() => current && setToggled({ key: current.key, open: false }));
  useEffect(() => {
    if (!voluntary) return undefined;
    const press = ({ target }: PointerEvent) => {
      if (target instanceof Node && !frame.current?.contains(target)) close();
    };
    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, [voluntary]);

  const detailId = useId();
  const toggle = () => current && setToggled({ key: current.key, open: !open });
  const expands = { "aria-expanded": open, "aria-controls": open ? detailId : undefined };
  const inline = !!current?.action || !!current?.dismiss;
  const tone =
    current && isRequest(current)
      ? "warning"
      : current?.kind === "finished"
        ? "success"
        : "neutral";
  const content = current && (
    <>
      {current.icon}
      {current.title && (
        <span className={current.kind === "working" ? "min-w-0 truncate" : "min-w-0 wrap-anywhere"}>
          {current.title}
        </span>
      )}
      {current.meta && (
        <span className="flex-none font-normal text-panel-muted tabular-nums">{current.meta}</span>
      )}
    </>
  );
  return (
    <div className="pointer-events-none @container absolute inset-x-0 bottom-[calc(100%+2px)] z-3 flex justify-center">
      <p className="sr-only" role="status">
        {face?.title}
      </p>
      {current && (
        <div
          ref={frame}
          className="pointer-events-auto relative origin-bottom overflow-clip rounded-3xl bg-pill text-sm text-panel-ink shadow-pill inset-ring inset-ring-panel-ink/13 data-leaving:translate-y-[3px] data-leaving:scale-94 data-leaving:opacity-0 motion-safe:transition-pill"
          data-kind={current.kind}
          data-leaving={!face || undefined}
          inert={!face}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !voluntary) return;
            event.stopPropagation();
            toggle();
          }}
        >
          {/* The frame animates around the content, which keeps its bottom line still while the pill grows. */}
          <div
            ref={inner}
            className="absolute bottom-0 left-1/2 flex w-max max-w-[100cqi] -translate-x-1/2 flex-col-reverse data-open:w-[min(380px,100cqi)]"
            data-open={open || undefined}
          >
            {inline ? (
              <div key={current.key} className={faceVariants({ tone })}>
                {content}
                {current.detail && (
                  <Button type="button" variant="soft" size="xs" {...expands} onClick={toggle}>
                    {t.errorDetails}
                  </Button>
                )}
                {current.action && (
                  <Button
                    type="button"
                    variant="soft"
                    size="xs"
                    className={cn("last:-mr-2", current.detail && "-ml-0.75")}
                    onClick={current.action.run}
                  >
                    {current.action.label}
                  </Button>
                )}
                {current.dismiss && (
                  <Hint side="top" label={t.dismiss}>
                    <IconButton
                      type="button"
                      tone="soft"
                      size="sm"
                      className="-mr-2 -ml-1"
                      aria-label={t.dismiss}
                      onClick={current.dismiss}
                    >
                      <X size={13} />
                    </IconButton>
                  </Hint>
                )}
              </div>
            ) : current.detail ? (
              <Pressable
                key={current.key}
                type="button"
                className={faceVariants({ tone, pressable: true })}
                {...expands}
                onClick={toggle}
              >
                {content}
                {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
              </Pressable>
            ) : current.open ? (
              <Pressable
                key={current.key}
                type="button"
                className={faceVariants({ tone, pressable: true })}
                onClick={current.open}
              >
                {content}
              </Pressable>
            ) : (
              <div key={current.key} className={faceVariants({ tone })}>
                {content}
              </div>
            )}
            {open && (
              <div
                key={current.key + ":detail"}
                id={detailId}
                className="grid max-h-[min(44cqh,340px)] gap-2 overflow-y-auto border-b border-panel-ink/10 px-3 pt-3 pb-2.5 wrap-anywhere motion-safe:animate-pill-reveal"
              >
                {current.detail}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const strokes = Array.from({ length: 10 }, (_, i) => i);
export function PillSpinner() {
  return (
    <svg
      className="size-4 stroke-ember motion-safe:animate-pill-spin"
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth={1.7}
      strokeLinecap="round"
      aria-hidden="true"
    >
      {strokes.map((i) => (
        <path key={i} d="M8 1v3.4" opacity={0.2 + i * 0.085} transform={`rotate(${i * 36} 8 8)`} />
      ))}
    </svg>
  );
}

const line =
  "flex min-h-6.5 min-w-0 items-center gap-2 text-left [&>svg]:text-panel-muted [&>span]:truncate";

/** A line of the details: an icon, then a `<span>` that keeps to one line. */
export const PillRow = (props: ComponentProps<"div">) => <div className={line} {...props} />;

export const PillLink = (props: ComponentProps<"button">) => (
  <Pressable type="button" className={cn(line, "hover:[&>span]:underline")} {...props} />
);

/** The time since `since`, in epoch milliseconds. */
export function Elapsed({ since }: { readonly since: number }) {
  const t = useMessages().workspace;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return t.elapsed(Math.max(0, Math.floor((now - since) / 1_000)));
}
