// @vitest-environment happy-dom
import { RegistryContext } from "@effect/atom-react";
import { type Conversation, ThreadId } from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { act, type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, assert, beforeEach, it, vi } from "vitest";

import { QueuedMessages } from "./QueuedMessages.tsx";

/** Stands for the server: each test says what a queue action does when it arrives. */
const server = vi.hoisted(() => ({
  reply: (_action: "edit" | "remove" | "send", _input: unknown): Promise<void> => Promise.resolve(),
}));

const atoms = await vi.hoisted(async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Result = await import("effect/reactivity/AsyncResult");
  type Queue = Pick<Conversation, "queued" | "queueHeld">;
  return { conversation: Atom.make<AsyncResult.AsyncResult<Queue>>(Result.initial()) };
});

vi.mock("./atoms.ts", async () => {
  const Atom = await import("effect/reactivity/Atom");
  const Effect = await import("effect/Effect");
  const action = (name: Parameters<typeof server.reply>[0]) => {
    const atom = Atom.fn((input: unknown) => Effect.promise(() => server.reply(name, input)));
    return () => atom;
  };
  return {
    conversationAtom: () => atoms.conversation,
    editQueuedAtom: action("edit"),
    removeQueuedAtom: action("remove"),
    sendQueuedAtom: action("send"),
    takeQueuedAtom: action("send"),
  };
});

const threadId = ThreadId.make("00000000-0000-0000-0000-000000000000");
const first = { id: "1", prompt: "first" };
const second = { id: "2", prompt: "second" };
let registry: AtomRegistry.AtomRegistry;
let root: Root;
let restored: string[];

const publish = (queued: Conversation["queued"]) =>
  registry.set(atoms.conversation, AsyncResult.success({ queued, queueHeld: false }));

/** The queue above a composer, with the chat's rule: a change to the queue disables its buttons. */
function Chat() {
  const [arranging, setArranging] = useState(false);
  return (
    <div>
      <QueuedMessages
        threadId={threadId}
        disabled={arranging}
        handle={async (action) => {
          setArranging(true);
          const result = await action;
          setArranging(false);
          return Exit.isSuccess(result);
        }}
        restore={(prompt) => restored.push(prompt)}
      />
      <div data-prompt-editor>
        <div className="cm-content" contentEditable="true" tabIndex={0} />
      </div>
    </div>
  );
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  server.reply = () => Promise.resolve();
  restored = [];
  registry = AtomRegistry.make();
  publish([first, second]);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(<RegistryContext value={registry}>{<Chat />}</RegistryContext>));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

const composer = () => document.querySelector<HTMLElement>(".cm-content")!;
const editor = () => document.querySelector("textarea");
/** A row's buttons, in the order they show: send now, edit, remove. */
const button = (row: number, name: "send" | "edit" | "remove") =>
  document.querySelectorAll("li")[row]!.querySelectorAll("button")[
    ["send", "edit", "remove"].indexOf(name)
  ]!;
const rows = () => [...document.querySelectorAll("li > p")].map((row) => row.textContent);
const click = (target: HTMLElement) => act(async () => target.click());
const key = (name: string) =>
  act(async () =>
    editor()!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })),
  );
const type = (text: string) =>
  act(async () => {
    const field = editor()!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
/** Waits for the queue's answer to an action and for what the page does with it. */
const settled = (check: () => void) =>
  vi.waitFor(async () => {
    // React applies what happened since the last look only when `act` returns.
    await act(async () => undefined);
    check();
  });
const focused = () => document.activeElement;

it("an edit opens with the caret at the end, and closing it returns to its Edit button", async () => {
  await click(button(1, "edit"));
  assert.strictEqual(focused(), editor());
  assert.strictEqual(editor()!.value, "second");
  assert.deepStrictEqual([editor()!.selectionStart, editor()!.selectionEnd], [6, 6]);
  await key("Escape");
  assert.isNull(editor());
  assert.strictEqual(focused(), button(1, "edit"));

  await click(button(0, "edit"));
  // Cancel is the last button of the row while it is edited.
  await click([...document.querySelectorAll("li")[0]!.querySelectorAll("button")].at(-1)!);
  assert.isNull(editor());
  assert.strictEqual(focused(), button(0, "edit"));
});

it("a saved edit returns to its Edit button, which was disabled while it was saved", async () => {
  const saved: unknown[] = [];
  const reply = Promise.withResolvers<void>();
  server.reply = (action, input) => {
    saved.push([action, input]);
    return reply.promise;
  };
  await click(button(0, "edit"));
  await type("first, changed");
  await key("Enter");
  assert.deepStrictEqual(saved, [["edit", { id: "1", prompt: "first, changed" }]]);
  assert.isTrue(button(0, "edit").disabled);
  publish([{ ...first, prompt: "first, changed" }, second]);
  await act(async () => reply.resolve());
  await settled(() => assert.strictEqual(focused(), button(0, "edit")));
  assert.deepStrictEqual(rows(), ["first, changed", "second"]);
  assert.deepStrictEqual(restored, []);
});

it("a removed or sent row leaves the focus in the composer", async () => {
  const actions: unknown[] = [];
  server.reply = async (action, input) => {
    actions.push([action, input]);
    publish(action === "remove" ? [second] : []);
  };
  await click(button(0, "remove"));
  await settled(() => assert.deepStrictEqual(rows(), ["second"]));
  assert.strictEqual(focused(), composer());

  composer().blur();
  await click(button(0, "send"));
  await settled(() => assert.isNull(document.querySelector("section")));
  assert.strictEqual(focused(), composer());
  assert.deepStrictEqual(actions, [
    ["remove", "1"],
    ["send", "2"],
  ]);
});

it("a row that could not be removed keeps the focus where it was", async () => {
  server.reply = () => Promise.reject(new Error("refused"));
  const remove = button(0, "remove");
  remove.focus();
  await click(remove);
  await settled(() => assert.isFalse(button(0, "remove").disabled));
  assert.deepStrictEqual(rows(), ["first", "second"]);
  assert.notStrictEqual(focused(), composer());
});

it("an edit stays open when the queue drains, and its text goes to the composer", async () => {
  await click(button(1, "edit"));
  await type("second, changed");
  await act(async () => publish([]));
  assert.strictEqual(editor()!.value, "second, changed");
  assert.deepStrictEqual(rows(), []);

  // The message went out with its old text, so the edit cannot be saved.
  server.reply = () => Promise.reject(new Error("This message was already sent."));
  await key("Enter");
  await settled(() => assert.deepStrictEqual(restored, ["second, changed"]));
  assert.isNull(document.querySelector("section"));
  assert.strictEqual(focused(), composer());
});

it("an edit closed after the queue drained returns to the composer", async () => {
  await click(button(0, "edit"));
  await act(async () => publish([]));
  await key("Escape");
  assert.isNull(document.querySelector("section"));
  assert.strictEqual(focused(), composer());
  assert.deepStrictEqual(restored, []);
});

it("an edit stays open while another thread is on screen", async () => {
  await click(button(0, "edit"));
  await type("first, but later");
  const show = (view: ReactNode) =>
    act(async () => root.render(<RegistryContext value={registry}>{view}</RegistryContext>));
  await show(null);
  await show(<Chat />);
  assert.strictEqual(editor()?.value, "first, but later");
});

it("an edit that fails to save stays open while its message still waits", async () => {
  server.reply = () => Promise.reject(new Error("offline"));
  await click(button(0, "edit"));
  await type("first, changed");
  await key("Enter");
  await settled(() => assert.strictEqual(editor()?.value, "first, changed"));
  assert.strictEqual(focused(), editor());
  assert.deepStrictEqual(restored, []);
  assert.deepStrictEqual(rows(), ["second"]);
});

it("names a queued message without text by its images and files", () => {
  const image = { id: "0".repeat(64) + ".png", name: "bug.png", mimeType: "image/png" } as const;
  const file = { kind: "file", path: "C:\\Game\\notes.md" } as const;
  act(() => publish([{ id: "3", prompt: "", images: [image], files: [file] }]));
  const row = document.querySelector("li")!;
  assert.strictEqual(row.querySelector("p")?.textContent, "bug.png, notes.md");
  assert.match(button(0, "send").getAttribute("aria-label") ?? "", /: bug\.png, notes\.md$/);
});
