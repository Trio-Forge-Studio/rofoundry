import { useEffect, useState } from "react";
import { X } from "./icons.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { Button, IconButton } from "./ui/button.tsx";

export function Toast({
  value,
  clear,
  text,
  undo,
}: {
  value: object;
  clear: (value: undefined) => void;
  text: string;
  undo?: (() => void) | undefined;
}) {
  const t = useMessages().workspace;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (hovered || focused || !value) return undefined;
    const timeout = window.setTimeout(() => clear(undefined), 6000);
    return () => window.clearTimeout(timeout);
  }, [value, clear, hovered, focused]);
  return (
    <div
      role="status"
      className="surface-glass fixed bottom-5 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 px-4 py-2 shadow-lg"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      {text}
      {undo && (
        <Button
          onClick={() => {
            clear(undefined);
            undo();
          }}
        >
          {t.undoAction}
        </Button>
      )}
      <IconButton aria-label={t.dismiss} onClick={() => clear(undefined)}>
        <X size={14} />
      </IconButton>
    </div>
  );
}
