import { RegistryContext, useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { ThreadId } from "@rofoundry/contracts";
import type * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { ArrowUp, Check, Image, Paperclip, Pencil, X } from "./icons.tsx";
import { useContext, useRef } from "react";

import {
  conversationAtom,
  editQueuedAtom,
  removeQueuedAtom,
  sendQueuedAtom,
  takeQueuedAtom,
} from "./atoms.ts";
import { useMessages } from "./i18n/runtime.ts";
import { Hint } from "./ui/tooltip.tsx";

/** The edit of a queued message that is not saved yet. It stays while another thread is on screen. */
const queuedEdit = Atom.family((_id: ThreadId) =>
  Atom.make<{ readonly id: string; readonly prompt: string } | undefined>(undefined).pipe(
    Atom.keepAlive,
  ),
);

/** The messages waiting for the running turn to end, above the composer. */
export function QueuedMessages({
  threadId,
  disabled,
  handle,
  restore,
}: {
  readonly threadId: ThreadId;
  readonly disabled: boolean;
  readonly handle: (action: Promise<Exit.Exit<void, unknown>>) => Promise<boolean>;
  /** Puts the text of an edit in the composer when its message went out before the edit was saved. */
  readonly restore: (prompt: string) => void;
}) {
  const t = useMessages().workspace;
  const registry = useContext(RegistryContext);
  const queue = useAtomValue(conversationAtom(threadId), (result) =>
    AsyncResult.isSuccess(result) ? result.value : undefined,
  );
  const edit = useAtomSet(editQueuedAtom(threadId), { mode: "promiseExit" });
  const remove = useAtomSet(removeQueuedAtom(threadId), { mode: "promiseExit" });
  const send = useAtomSet(sendQueuedAtom(threadId), { mode: "promiseExit" });
  // A message with images or files is edited in the composer, which is where they are added and
  // removed.
  const take = useAtomSet(takeQueuedAtom(threadId), { mode: "promiseExit" });
  const [editing, setEditing] = useAtom(queuedEdit(threadId));
  const section = useRef<HTMLElement>(null);
  // The row whose Edit button takes the focus back when its editor closes.
  const edited = useRef<string>(undefined);
  const queued = queue?.queued ?? [];
  const sent = editing && !queued.some((message) => message.id === editing.id);
  if (!queued.length && !editing) return null;

  const composer = () =>
    section.current?.parentElement?.querySelector<HTMLElement>(
      '[data-prompt-editor] .cm-content[contenteditable="true"]',
    );
  /** Closes the editor. Focus returns to the row, or to the composer when the row is gone. */
  const close = () => {
    if (sent) composer()?.focus();
    else edited.current = editing?.id;
    setEditing(undefined);
  };
  const save = async () => {
    if (!editing) return;
    const field = composer();
    close();
    if (!editing.prompt.trim() || (await handle(edit(editing)))) return;
    edited.current = undefined;
    const now = registry.get(conversationAtom(threadId));
    const waiting =
      AsyncResult.isSuccess(now) && now.value.queued.some((message) => message.id === editing.id);
    // An edit that was not saved stays open. When its message went out meanwhile, the text goes
    // to the composer.
    if (waiting) {
      setEditing(editing);
      return;
    }
    restore(editing.prompt);
    field?.focus();
  };
  /** Runs an action that takes the row out of the queue, then moves the focus to the composer. */
  const leave = async (action: Promise<Exit.Exit<void, unknown>>) => {
    const field = composer();
    if (await handle(action)) field?.focus();
  };
  const label = (action: string, prompt: string) => t.queuedAction(action, prompt.slice(0, 80));
  const editor = editing && (
    <form
      className="flex min-w-0 flex-1 items-start gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <textarea
        autoFocus
        aria-label={t.queuedMessage}
        className="thread-queue-edit"
        rows={Math.min(6, editing.prompt.split("\n").length)}
        value={editing.prompt}
        onFocus={({ currentTarget }) =>
          currentTarget.setSelectionRange(currentTarget.value.length, currentTarget.value.length)
        }
        onChange={(event) => setEditing({ id: editing.id, prompt: event.target.value })}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void save();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            close();
          }
        }}
      />
      <Hint label={t.saveQueued}>
        <button type="submit" className="icon" aria-label={t.saveQueued} disabled={disabled}>
          <Check size={14} />
        </button>
      </Hint>
      <Hint label={t.cancelEdit}>
        <button type="button" className="icon" aria-label={t.cancelEdit} onClick={close}>
          <X size={14} />
        </button>
      </Hint>
    </form>
  );
  const title = queue?.queueHeld ? t.queuePaused : t.queued;
  return (
    <section ref={section} className="thread-queue surface-glass" aria-label={title}>
      <h3 className="mb-0.5 text-xs font-medium text-muted">{title}</h3>
      <ol>
        {queued.map((message) => (
          <li key={message.id}>
            {editing?.id === message.id ? (
              editor
            ) : (
              <>
                {!!message.images?.length && (
                  <span
                    className="thread-queue-images"
                    title={message.images.map((image) => image.name).join("\n")}
                  >
                    <Image size={13} aria-hidden />
                    <span className="sr-only">{t.imageCount(message.images.length)}</span>
                    <span aria-hidden>{message.images.length}</span>
                  </span>
                )}
                {!!message.files?.length && (
                  <span
                    className="thread-queue-images"
                    title={message.files.map((file) => file.path).join("\n")}
                  >
                    <Paperclip size={13} aria-hidden />
                    <span className="sr-only">{t.fileCount(message.files.length)}</span>
                    <span aria-hidden>{message.files.length}</span>
                  </span>
                )}
                <p title={message.prompt}>{message.prompt}</p>
                <Hint label={t.sendNow}>
                  <button
                    type="button"
                    className="icon"
                    aria-label={label(t.sendNow, message.prompt)}
                    disabled={disabled}
                    onClick={() => void leave(send(message.id))}
                  >
                    <ArrowUp size={14} />
                  </button>
                </Hint>
                <Hint label={t.editQueued}>
                  <button
                    type="button"
                    className="icon"
                    ref={(button) => {
                      if (!button || edited.current !== message.id) return;
                      // The button is disabled while the edit is saved, and takes the focus after.
                      button.focus();
                      if (document.activeElement === button) edited.current = undefined;
                    }}
                    aria-label={label(t.editQueued, message.prompt)}
                    disabled={disabled}
                    onClick={() =>
                      message.images?.length || message.files?.length
                        ? void leave(take(message))
                        : setEditing(message)
                    }
                  >
                    <Pencil size={14} />
                  </button>
                </Hint>
                <Hint label={t.removeQueued}>
                  <button
                    type="button"
                    className="icon"
                    aria-label={label(t.removeQueued, message.prompt)}
                    disabled={disabled}
                    onClick={() => void leave(remove(message.id))}
                  >
                    <X size={14} />
                  </button>
                </Hint>
              </>
            )}
          </li>
        ))}
        {sent && <li>{editor}</li>}
      </ol>
    </section>
  );
}
