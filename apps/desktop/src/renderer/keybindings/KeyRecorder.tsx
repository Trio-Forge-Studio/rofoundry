// Adapted from t3code, Copyright (c) 2026 T3 Tools Inc. (MIT). See THIRD_PARTY_NOTICES.md.
import { useState, type Ref } from "react";
import { Pressable } from "../ui/button.tsx";

/** A button that shows the keys of a setting and records new ones once clicked. Esc keeps the old ones. */
export function KeyRecorder<T>({
  parts,
  label,
  prompt,
  unassigned,
  read,
  readUp,
  onRecord,
  onCancel,
  ref,
}: {
  parts: readonly string[];
  label: string;
  prompt: string;
  /** Shown when there are no keys. */
  unassigned?: string;
  /** What a key press records. Without a value the recorder waits for the next press. */
  read: (event: KeyboardEvent) => T | undefined;
  /** What a key release records, for a setting that waits for the whole press. */
  readUp?: (event: KeyboardEvent) => T | undefined;
  onRecord: (value: T) => void;
  /** The recording ended and the old keys stay. */
  onCancel?: () => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}) {
  const [recording, setRecording] = useState(false);
  const cancel = () => {
    if (!recording) return;
    setRecording(false);
    onCancel?.();
  };
  const record = (next: T | undefined) => {
    if (next === undefined) return;
    setRecording(false);
    onRecord(next);
  };
  return (
    <Pressable
      ref={ref}
      data-slot="key-recorder"
      className="flex min-w-0 flex-wrap items-center justify-end gap-y-1 rounded-md p-1 text-sm hover:bg-raised aria-pressed:bg-selection aria-pressed:text-selection-ink"
      data-keybinding-capture={recording ? "" : undefined}
      aria-pressed={recording}
      aria-label={recording ? prompt : label + ", " + (parts.join(" ") || unassigned)}
      onClick={(event) => {
        event.currentTarget.focus();
        setRecording(true);
      }}
      onBlur={cancel}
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
          cancel();
          return;
        }
        record(read(event.nativeEvent));
      }}
      onKeyUp={(event) => {
        if (!recording || !readUp) return;
        event.preventDefault();
        record(readUp(event.nativeEvent));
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
    </Pressable>
  );
}
