// Adapted from t3code, Copyright (c) 2026 T3 Tools Inc. (MIT). See THIRD_PARTY_NOTICES.md.
import { useState, type Ref } from "react";

/** A button that shows the keys of a setting and records new ones once clicked. Esc keeps the old ones. */
export function KeyRecorder<T>({
  parts,
  label,
  prompt,
  unassigned,
  read,
  onRecord,
  ref,
}: {
  parts: readonly string[];
  label: string;
  prompt: string;
  /** Shown when there are no keys. */
  unassigned?: string;
  /** What a key press records. Without a value the recorder waits for the next press. */
  read: (event: KeyboardEvent) => T | undefined;
  onRecord: (value: T) => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}) {
  const [recording, setRecording] = useState(false);
  return (
    <button
      ref={ref}
      className="flex min-w-0 flex-wrap items-center justify-end gap-y-1 rounded-md p-1 text-[13px] hover:bg-raised aria-pressed:bg-selection aria-pressed:text-selection-ink"
      data-keybinding-capture={recording ? "" : undefined}
      aria-pressed={recording}
      aria-label={recording ? prompt : label + ", " + (parts.join(" ") || unassigned)}
      onClick={(event) => {
        event.currentTarget.focus();
        setRecording(true);
      }}
      onBlur={() => setRecording(false)}
      onKeyDown={(event) => {
        if (!recording) return;
        event.preventDefault();
        event.stopPropagation();
        if (
          event.key === "Escape" &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.shiftKey &&
          !event.metaKey
        ) {
          setRecording(false);
          return;
        }
        const next = read(event.nativeEvent);
        if (next === undefined) return;
        setRecording(false);
        onRecord(next);
      }}
    >
      <span role="status" className={recording ? "" : "sr-only"}>
        {recording ? prompt : ""}
      </span>
      {!recording &&
        (parts.length ? (
          parts.map((part) => (
            <kbd key={part} className="max-w-full truncate bg-panel py-0.5">
              {part}
            </kbd>
          ))
        ) : (
          <span className="text-muted">{unassigned}</span>
        ))}
    </button>
  );
}
