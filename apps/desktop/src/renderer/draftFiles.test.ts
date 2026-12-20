import { assert, it } from "@effect/vitest";
import { maxTurnFiles, ThreadId } from "@rofoundry/contracts";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { attachFiles, draftFiles, fileName, unsentFiles } from "./draftFiles.ts";
import { imageProblem } from "./draftImages.ts";

const key = ThreadId.make("0d0b5c0e-3f0c-4e0e-9a43-0f5a1f0f6f10");
const file = (path: string) => ({ kind: "file", path }) as const;

it("adds each path once and stops at the limit", () => {
  const registry = AtomRegistry.make();
  const folder = { kind: "folder", path: "C:\\Game\\art" } as const;
  attachFiles(registry, key, [file("C:\\Game\\notes.md"), folder, file("C:\\Game\\notes.md")]);
  assert.deepStrictEqual(registry.get(draftFiles(key)), [file("C:\\Game\\notes.md"), folder]);
  assert.isUndefined(registry.get(imageProblem(key)));

  const many = Array.from({ length: maxTurnFiles }, (_, at) => file(`C:\\Game\\${at}.lua`));
  attachFiles(registry, key, many);
  assert.strictEqual(registry.get(draftFiles(key))?.length, maxTurnFiles);
  assert.strictEqual(registry.get(imageProblem(key)), "fileCount");
});

it("keeps the files a message did not send", () => {
  const kept = file("/home/dev/kept.md");
  const sent = file("/home/dev/sent.md");
  assert.deepStrictEqual(unsentFiles([kept, sent], [sent]), [kept]);
  assert.isUndefined(unsentFiles([sent], [sent]));
  assert.deepStrictEqual(unsentFiles([kept], undefined), [kept]);
});

it("names a file or folder by the last part of its path", () => {
  assert.strictEqual(fileName("C:\\Game\\art\\"), "art");
  assert.strictEqual(fileName("/home/dev/notes.md"), "notes.md");
});
