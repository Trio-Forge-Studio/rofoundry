import { assert, it } from "@effect/vitest";

import { enterKey, followUpFor, submitWay, unsentText } from "./followUp.ts";
import { matchCommand, resolveRules } from "./keybindings/rules.ts";

const key = (modifiers: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey" | "altKey", true>>) => ({
  key: "Enter",
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...modifiers,
});

it("a message sent during a turn steers by default and the other send swaps the choice", () => {
  assert.equal(followUpFor(undefined, false), "steer");
  assert.equal(followUpFor(undefined, true), "queue");
  assert.equal(followUpFor("steer", true), "queue");
  assert.equal(followUpFor("queue", false), "queue");
  assert.equal(followUpFor("queue", true), "steer");
});

it("Enter sends and Shift+Enter breaks the line unless a shortcut is bound to the keys", () => {
  const bound = () => true;
  const free = () => false;
  assert.equal(enterKey(key({}), bound), "send");
  assert.equal(enterKey(key({ shiftKey: true }), bound), "newline");
  assert.equal(enterKey(key({ ctrlKey: true }), bound), "shortcut");
  assert.equal(enterKey(key({ metaKey: true }), bound), "shortcut");
  assert.equal(enterKey(key({ altKey: true }), bound), "shortcut");
  assert.equal(enterKey(key({ ctrlKey: true, shiftKey: true }), bound), "shortcut");
  // With no shortcut on them, the keys do what they did before the shortcut existed.
  assert.equal(enterKey(key({ ctrlKey: true }), free), "send");
  assert.equal(enterKey(key({ altKey: true }), free), "send");
  assert.equal(enterKey(key({ ctrlKey: true, shiftKey: true }), free), "newline");
});

it("Ctrl+Enter in the prompt editor is the other send, and it can be rebound", () => {
  const defaults = resolveRules({}, false);
  const composer = () => ({ composerFocus: true });
  const send = key({ ctrlKey: true });
  assert.equal(matchCommand(send, defaults, composer, false), "composer.sendAlternate");
  assert.isNull(matchCommand(send, defaults, () => ({ composerFocus: false }), false));
  assert.isNull(matchCommand(key({}), defaults, composer, false));
  assert.equal(
    matchCommand(key({ metaKey: true }), resolveRules({}, true), composer, true),
    "composer.sendAlternate",
  );
  const rebound = resolveRules(
    { "composer.sendAlternate": [{ key: "alt+enter", when: "composerFocus" }] },
    false,
  );
  assert.isNull(matchCommand(send, rebound, composer, false));
  assert.equal(
    matchCommand(key({ altKey: true }), rebound, composer, false),
    "composer.sendAlternate",
  );
});

it("a send put off for a dictation or for images goes out the way its key asked", () => {
  const flag = { current: false };
  const ways: boolean[] = [];
  // The second submit stands for the send that runs once the images are in the draft.
  const submit = () => {
    const { other, later } = submitWay(flag, submit);
    if (ways.push(other) === 1) later();
  };
  flag.current = true;
  submit();
  assert.deepStrictEqual(ways, [true, true]);
  assert.isFalse(flag.current);
  ways.length = 0;
  submit();
  assert.deepStrictEqual(ways, [false, false]);
});

it("a sent message leaves the draft, and what was typed while it went out stays", () => {
  assert.isUndefined(unsentText("fix the door", "fix the door"));
  assert.strictEqual(unsentText("fix the door\n\nand the roof", "fix the door"), "and the roof");
  assert.strictEqual(unsentText("first fix the door", "fix the door"), "first fix the door");
  assert.isUndefined(unsentText(undefined, "fix the door"));
});
