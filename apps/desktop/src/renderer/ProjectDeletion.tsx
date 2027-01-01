import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { Project } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Check, Copy, Folder, LoaderCircle, Trash2 } from "./icons.tsx";
import { useLayoutEffect, useRef, useState } from "react";
import { projectAvailableAtom } from "./atoms.ts";
import { Modal } from "./Dialogs.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";

export function DeleteDialog({
  project,
  busy,
  error,
  remove,
  dismiss,
}: {
  readonly project: Project;
  readonly busy: boolean;
  readonly error: string;
  readonly remove: () => void;
  readonly dismiss: () => void;
}) {
  const { projects: t, threads } = useMessages();
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState<"copied" | "copyFailed">();
  const input = useRef<HTMLInputElement>(null);
  const source = projectAvailableAtom(project.id);
  const check = useAtomRefresh(source);
  // The hub deletes the folder only while it is still this project's repository.
  const owned = useAtomValue(source, (state) =>
    AsyncResult.isSuccess(state) ? state.value : undefined,
  );
  useLayoutEffect(check, [check]);
  const ready = typed.trim() === project.name.trim() && owned !== undefined && !busy;
  return (
    <Modal
      open
      busy={busy}
      dismiss={dismiss}
      title={t.deletion.confirm(project.name)}
      icon={<Trash2 size={16} className="text-danger" />}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) remove();
        }}
      >
        <div className="space-y-3 p-5">
          <p className="text-muted">
            {owned === false ? t.deletion.withoutFolder : t.deletion.everything}
            <strong className="block font-medium text-danger">{t.deletion.permanent}</strong>
          </p>
          <code className="flex items-start gap-2 rounded-md bg-raised px-2.5 py-2 leading-4 text-raised-ink inset-ring inset-ring-line">
            <Folder size={14} className="mt-px text-muted" />
            <span className="min-w-0 wrap-anywhere">{project.folder}</span>
          </code>
        </div>
        <div className="px-5 pb-5 text-muted">
          {t.deletion.typeBefore}{" "}
          <Tooltip>
            <TooltipTrigger
              delay={300}
              type="button"
              aria-label={`${t.deletion.copyName}: ${project.name}`}
              disabled={busy}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-raised px-1.5 py-0.5 text-left font-medium text-raised-ink inset-ring inset-ring-line enabled:hover:inset-ring-edge"
              onClick={async () => {
                input.current?.focus();
                try {
                  await navigator.clipboard.writeText(project.name);
                  setCopied("copied");
                } catch {
                  setCopied("copyFailed");
                }
              }}
            >
              <span className="min-w-0 wrap-anywhere">{project.name}</span>
              {copied === "copied" ? <Check size={14} /> : <Copy size={14} />}
            </TooltipTrigger>
            <TooltipContent side="top">
              {t.deletion.copyName} <kbd>Ctrl C</kbd>
            </TooltipContent>
          </Tooltip>{" "}
          {t.deletion.typeAfter}
          <span
            aria-live="polite"
            className={copied === "copyFailed" ? "ml-2 text-danger" : "sr-only"}
          >
            {copied && threads[copied]}
          </span>
          <Input
            ref={input}
            name="projectName"
            className="mt-3 block w-full"
            aria-label={`${t.deletion.typeBefore} ${project.name} ${t.deletion.typeAfter}`}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onCopy={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget;
              // Text selected in the field copies as usual.
              if (selectionStart !== selectionEnd) return;
              event.preventDefault();
              event.clipboardData.setData("text/plain", project.name);
              setCopied("copied");
            }}
          />
          {error && !busy && (
            <p role="alert" className="mt-3 text-danger wrap-anywhere">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <Button type="button" disabled={busy} onClick={dismiss}>
            {t.cancel}
          </Button>
          <Button type="submit" variant="destructive" disabled={!ready}>
            {busy && <LoaderCircle size={15} className="motion-safe:animate-spin" />}
            {busy ? t.deletion.running : t.deletion.action}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
