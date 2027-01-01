import { RegistryContext, useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { QueuedMessage, ThreadId } from "@rofoundry/contracts";
import type * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { ArrowUp, Check, Image, Paperclip, Pencil, X } from "./icons.tsx";
import { type ReactNode, useContext, useRef } from "react";

import {
  conversationAtom,
  editQueuedAtom,
  removeQueuedAtom,
  sendQueuedAtom,
  takeQueuedAtom,
} from "./atoms.ts";
import { fileName } from "./draftFiles.ts";
import { useMessages } from "./i18n/runtime.ts";
import { IconButton } from "./ui/button.tsx";
import { Textarea } from "./ui/input.tsx";
import { Hint } from "./ui/tooltip.tsx";

/** The edit of a queued message that is not saved yet. It stays while another thread is on screen. */
const queuedEdit = Atom.family((_id: ThreadId) =>
  Atom.make<{ readonly id: string; readonly prompt: string } | undefined>(undefined).pipe(
    Atom.keepAlive,
  ),
);

/** What names a queued message: its text, else its images and files. */
const messageText = ({ prompt, images = [], files = [] }: QueuedMessage) =>
  prompt.trim()
    ? prompt
    : [...images.map(({ name }) => name), ...files.map(({ path }) => fileName(path))].join(", ");

/** How many images or files a queued message has. */
function Attachments({
  icon,
  names,
  label,
}: {
  readonly icon: ReactNode;
  readonly names: readonly string[];
  readonly label: string;
}) {
  return (
    <span
      className="mt-0.75 mr-1.5 inline-flex items-center gap-0.75 rounded-sm border border-line px-1.25 py-px text-xs text-muted"
      title={names.join("\n")}
    >
      {icon}
      <span className="sr-only">{label}</span>
      <span aria-hidden>{names.length}</span>
    </span>
  );
}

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
  const label = (action: string, message: QueuedMessage) =>
    t.queuedAction(action, messageText(message).slice(0, 80));
  const editor = editing && (
    <form
      className="flex min-w-0 flex-1 items-start gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Textarea
        size="sm"
        autoFocus
        aria-label={t.queuedMessage}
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
        <IconButton type="submit" aria-label={t.saveQueued} disabled={disabled}>
          <Check size={14} />
        </IconButton>
      </Hint>
      <Hint label={t.cancelEdit}>
        <IconButton type="button" aria-label={t.cancelEdit} onClick={close}>
          <X size={14} />
        </IconButton>
      </Hint>
    </form>
  );
  const title = queue?.queueHeld ? t.queuePaused : t.queued;
  return (
    <section
      ref={section}
      className="surface-glass max-h-[30vh] overflow-y-auto rounded-xl py-2 pr-2 pl-3"
      aria-label={title}
    >
      <h3 className="mb-0.5 text-xs font-medium text-muted">{title}</h3>
      <ol>
        {queued.map((message) => (
          <li key={message.id} className="flex min-w-0 items-start gap-0.5">
            {editing?.id === message.id ? (
              editor
            ) : (
              <>
                {!!message.images?.length && (
                  <Attachments
                    icon={<Image size={13} aria-hidden />}
                    names={message.images.map((image) => image.name)}
                    label={t.imageCount(message.images.length)}
                  />
                )}
                {!!message.files?.length && (
                  <Attachments
                    icon={<Paperclip size={13} aria-hidden />}
                    names={message.files.map((file) => file.path)}
                    label={t.fileCount(message.files.length)}
                  />
                )}
                <p
                  className="line-clamp-2 min-w-0 flex-1 py-1 text-sm whitespace-pre-wrap"
                  title={messageText(message)}
                >
                  {messageText(message)}
                </p>
                <Hint label={t.sendNow}>
                  <IconButton
                    type="button"
                    aria-label={label(t.sendNow, message)}
                    disabled={disabled}
                    onClick={() => void leave(send(message.id))}
                  >
                    <ArrowUp size={14} />
                  </IconButton>
                </Hint>
                <Hint label={t.editQueued}>
                  <IconButton
                    type="button"
                    ref={(button) => {
                      if (!button || edited.current !== message.id) return;
                      // The button is disabled while the edit is saved, and takes the focus after.
                      button.focus();
                      if (document.activeElement === button) edited.current = undefined;
                    }}
                    aria-label={label(t.editQueued, message)}
                    disabled={disabled}
                    onClick={() =>
                      message.images?.length || message.files?.length
                        ? void leave(take(message))
                        : setEditing(message)
                    }
                  >
                    <Pencil size={14} />
                  </IconButton>
                </Hint>
                <Hint label={t.removeQueued}>
                  <IconButton
                    type="button"
                    aria-label={label(t.removeQueued, message)}
                    disabled={disabled}
                    onClick={() => void leave(remove(message.id))}
                  >
                    <X size={14} />
                  </IconButton>
                </Hint>
              </>
            )}
          </li>
        ))}
        {sent && <li className="flex min-w-0">{editor}</li>}
      </ol>
    </section>
  );
}
