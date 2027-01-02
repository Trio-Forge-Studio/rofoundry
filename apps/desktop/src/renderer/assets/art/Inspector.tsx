import { useState, type ReactNode } from "react";
import { Clapperboard, Eye, EyeOff, Scan, Send, Shapes, X } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { Button, IconButton, Pressable } from "../../ui/button.tsx";
import { cn } from "../../ui/cn.ts";
import { Textarea } from "../../ui/input.tsx";
import { message } from "../Review.tsx";
import type { Part } from "./parts.ts";
import { StageNotice } from "./StageNotice.tsx";
import { partLabel } from "./subjects.ts";

/** The server accepts 2000 characters, with the lines that say what the person points at. */
const limit = 1600;

function Attached({
  icon,
  label,
  onRemove,
}: {
  icon: ReactNode;
  label: string;
  onRemove: () => void;
}) {
  const a = useMessages().art;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-action/19 py-0.75 pr-0.75 pl-2 text-xs font-semibold">
      {icon}
      <span className="truncate">{label}</span>
      <IconButton
        type="button"
        size="xs"
        aria-label={a.detach(label)}
        title={a.detach(label)}
        onClick={onRemove}
      >
        <X size={12} />
      </IconButton>
    </span>
  );
}

/** A message to the agent. What the person points at on the stage goes with it. */
export function Request({
  moment,
  part,
  onDetachMoment,
  onDetachPart,
  send,
  onOpen,
}: {
  moment: string | undefined;
  part: string | undefined;
  onDetachMoment: () => void;
  onDetachPart: () => void;
  send: (text: string) => Promise<void>;
  onOpen: () => void;
}) {
  const t = useMessages();
  const a = t.art;
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string>();
  const ready = text.trim() !== "" && state !== "sending";
  async function submit() {
    if (!ready) return;
    setState("sending");
    setError(undefined);
    try {
      await send(text.trim());
      setText("");
      setState("sent");
    } catch (cause) {
      setError(message(cause, t.assets.operationFailed));
      setState("idle");
    }
  }
  return (
    <form
      className="mr-3.5 grid flex-none gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3 className="text-xs font-semibold text-panel-muted">{a.request}</h3>
      <div className="grid gap-2 rounded-xl border border-edge bg-input p-2.5 text-ink focus-within:border-ember">
        {(part || moment) && (
          <div className="flex flex-wrap gap-1.5">
            {part && (
              <Attached
                icon={<Shapes size={13} />}
                label={partLabel(part)}
                onRemove={onDetachPart}
              />
            )}
            {moment && (
              <Attached
                icon={<Clapperboard size={13} />}
                label={moment}
                onRemove={onDetachMoment}
              />
            )}
          </div>
        )}
        <Textarea
          variant="bare"
          className="field-sizing-content max-h-[30vh]"
          aria-label={t.assets.comment}
          placeholder={a.requestPlaceholder}
          maxLength={limit}
          rows={3}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setState("idle");
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void submit();
          }}
        />
        <Button type="submit" variant="primary" className="justify-self-end" disabled={!ready}>
          <Send size={14} /> {t.assets.sendComment}
        </Button>
      </div>
      {state === "sent" && (
        <p className="flex items-center justify-between gap-2 text-panel-muted" role="status">
          {t.assets.commentSent}
          <Button type="button" onClick={onOpen}>
            {a.openThread}
          </Button>
        </p>
      )}
      {error && <StageNotice title={a.sendFailed} details={error} />}
    </form>
  );
}

export function Parts({
  parts,
  hidden,
  selected,
  hovered,
  onSelect,
  onHover,
  onHide,
}: {
  parts: readonly Part[];
  hidden: ReadonlySet<string>;
  selected: string | undefined;
  hovered: string | undefined;
  onSelect: (part: string | undefined) => void;
  onHover: (part: string | undefined) => void;
  onHide: (hidden: ReadonlySet<string>) => void;
}) {
  const t = useMessages();
  const a = t.art;
  function isolate(name: string, alone: boolean) {
    const others = parts.filter((part) => part.name !== name).map((part) => part.name);
    onHide(new Set(alone ? [] : others));
  }
  function toggle(name: string) {
    const next = new Set(hidden);
    if (!next.delete(name)) next.add(name);
    onHide(next);
  }
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-1.5" aria-label={a.parts}>
      <header className="mr-3.5 flex justify-between text-xs text-panel-muted">
        <h3 className="font-semibold">{a.parts}</h3>
        {hidden.size > 0 ? (
          <Button type="button" variant="link" size="inline" onClick={() => onHide(new Set())}>
            {a.showAll}
          </Button>
        ) : (
          <span>{parts.length.toLocaleString(t.tag)}</span>
        )}
      </header>
      <ul
        className="-ml-2 min-h-0 flex-1 scrollbar-gutter-stable overflow-y-auto pr-2 pb-3"
        onPointerLeave={() => onHover(undefined)}
      >
        {parts.map(({ name, triangles }) => {
          const label = partLabel(name);
          const off = hidden.has(name);
          const alone = !off && hidden.size === parts.length - 1;
          const visibility = off ? a.showPart(label) : a.hidePart(label);
          return (
            <li
              key={name}
              className={cn(
                "group/part flex items-center rounded-md pr-0.5",
                selected === name ? "bg-action/20" : hovered === name && "bg-raised",
                off && "text-panel-muted",
              )}
              onPointerEnter={() => onHover(name)}
            >
              <Pressable
                type="button"
                className={cn(
                  "flex min-w-0 flex-1 items-baseline justify-between gap-2 py-1.5 pr-1 pl-2 text-left",
                  off && "opacity-55",
                )}
                aria-pressed={selected === name}
                onClick={() => onSelect(selected === name ? undefined : name)}
              >
                <span className="truncate">{label}</span>
                <small className="text-xs text-panel-muted tabular-nums">
                  {triangles.toLocaleString(t.tag)}
                </small>
              </Pressable>
              <span
                className={
                  alone
                    ? undefined
                    : "opacity-0 group-hover/part:opacity-100 has-focus-visible:opacity-100"
                }
              >
                <IconButton
                  type="button"
                  size="sm"
                  tone="accent"
                  aria-pressed={alone}
                  title={a.isolatePart(label)}
                  aria-label={a.isolatePart(label)}
                  onClick={() => isolate(name, alone)}
                >
                  <Scan size={14} />
                </IconButton>
              </span>
              <IconButton
                type="button"
                size="sm"
                title={visibility}
                aria-label={visibility}
                onClick={() => toggle(name)}
              >
                {off ? <EyeOff size={14} /> : <Eye size={14} />}
              </IconButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
