import {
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
import { Hint } from "./ui/tooltip.tsx";
import "./status-pill.css";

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
    const chat = outer.closest<HTMLElement>(".thread-chat");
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
  const content = current && (
    <>
      {current.icon}
      {current.title && <span className="pill-title">{current.title}</span>}
      {current.meta && <span className="pill-meta">{current.meta}</span>}
    </>
  );
  return (
    <div className="pill-anchor">
      <p className="sr-only" role="status">
        {face?.title}
      </p>
      {current && (
        <div
          ref={frame}
          className="pill"
          data-kind={current.kind}
          data-leaving={!face || undefined}
          inert={!face}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !voluntary) return;
            event.stopPropagation();
            toggle();
          }}
        >
          <div ref={inner} className="pill-inner" data-open={open || undefined}>
            {inline ? (
              <div key={current.key} className="pill-face">
                {content}
                {current.detail && (
                  <button type="button" className="pill-action" {...expands} onClick={toggle}>
                    {t.errorDetails}
                  </button>
                )}
                {current.action && (
                  <button type="button" className="pill-action" onClick={current.action.run}>
                    {current.action.label}
                  </button>
                )}
                {current.dismiss && (
                  <Hint side="top" label={t.dismiss}>
                    <button
                      type="button"
                      className="pill-dismiss"
                      aria-label={t.dismiss}
                      onClick={current.dismiss}
                    >
                      <X size={13} />
                    </button>
                  </Hint>
                )}
              </div>
            ) : current.detail ? (
              <button
                key={current.key}
                type="button"
                className="pill-face"
                {...expands}
                onClick={toggle}
              >
                {content}
                {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
              </button>
            ) : current.open ? (
              <button key={current.key} type="button" className="pill-face" onClick={current.open}>
                {content}
              </button>
            ) : (
              <div key={current.key} className="pill-face">
                {content}
              </div>
            )}
            {open && (
              <div key={current.key + ":detail"} id={detailId} className="pill-detail">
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
    <svg className="pill-spinner" viewBox="0 0 16 16" aria-hidden="true">
      {strokes.map((i) => (
        <path key={i} d="M8 1v3.4" opacity={0.2 + i * 0.085} transform={`rotate(${i * 36} 8 8)`} />
      ))}
    </svg>
  );
}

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
