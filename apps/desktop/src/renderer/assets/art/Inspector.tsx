import { useState, type ReactNode } from "react";
import { Clapperboard, Eye, EyeOff, Scan, Send, Shapes, X } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { message } from "../Review.tsx";
import type { Part } from "./parts.ts";
import { StageNotice } from "./StageView.tsx";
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
    <span className="art-attached">
      {icon}
      <span>{label}</span>
      <button type="button" aria-label={a.detach(label)} title={a.detach(label)} onClick={onRemove}>
        <X size={12} />
      </button>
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
      className="art-request"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3>{a.request}</h3>
      <div className="art-request-box">
        {(part || moment) && (
          <div className="art-attachments">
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
        <textarea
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
        <button type="submit" className="primary" disabled={!ready}>
          <Send size={14} /> {t.assets.sendComment}
        </button>
      </div>
      {state === "sent" && (
        <p className="art-sent" role="status">
          {t.assets.commentSent}
          <button type="button" className="secondary" onClick={onOpen}>
            {a.openThread}
          </button>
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
    <section className="art-parts" aria-label={a.parts}>
      <header>
        <h3>{a.parts}</h3>
        {hidden.size > 0 ? (
          <button type="button" onClick={() => onHide(new Set())}>
            {a.showAll}
          </button>
        ) : (
          <span>{parts.length.toLocaleString(t.tag)}</span>
        )}
      </header>
      <ul onPointerLeave={() => onHover(undefined)}>
        {parts.map(({ name, triangles }) => {
          const label = partLabel(name);
          const off = hidden.has(name);
          const alone = !off && hidden.size === parts.length - 1;
          const visibility = off ? a.showPart(label) : a.hidePart(label);
          return (
            <li
              key={name}
              data-hovered={hovered === name}
              data-off={off}
              onPointerEnter={() => onHover(name)}
            >
              <button
                type="button"
                className="art-part"
                aria-pressed={selected === name}
                onClick={() => onSelect(selected === name ? undefined : name)}
              >
                <span>{label}</span>
                <small>{triangles.toLocaleString(t.tag)}</small>
              </button>
              <button
                type="button"
                className="art-part-tool"
                data-quiet={!alone}
                aria-pressed={alone}
                title={a.isolatePart(label)}
                aria-label={a.isolatePart(label)}
                onClick={() => isolate(name, alone)}
              >
                <Scan size={14} />
              </button>
              <button
                type="button"
                className="art-part-tool"
                title={visibility}
                aria-label={visibility}
                onClick={() => toggle(name)}
              >
                {off ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
