import { assert, it } from "@effect/vitest";

import { describe, fileName, serverPath } from "./TurnFiles.ts";

it("reads a Windows path from inside WSL", () => {
  assert.strictEqual(serverPath("C:\\Users\\dev\\Game", true), "/mnt/c/Users/dev/Game");
  assert.strictEqual(serverPath("D:/art/door.fbx", true), "/mnt/d/art/door.fbx");
  assert.strictEqual(
    serverPath("\\\\wsl.localhost\\Debian\\home\\dev\\notes.md", true),
    "/home/dev/notes.md",
  );
  assert.strictEqual(serverPath("\\\\wsl$\\Debian", true), "/");
  assert.strictEqual(serverPath("/home/dev/notes.md", true), "/home/dev/notes.md");
  assert.strictEqual(serverPath("C:\\Users\\dev\\Game", false), "C:\\Users\\dev\\Game");
});

it("points the agent to each file and folder by name and path", () => {
  assert.strictEqual(fileName("C:\\Users\\dev\\Game\\"), "Game");
  assert.strictEqual(fileName("/home/dev/notes.md"), "notes.md");
  assert.deepStrictEqual(
    describe([
      { kind: "file", path: "/home/dev/notes.md" },
      { kind: "folder", path: "/home/dev/art" },
    ]),
    [
      '[Attached file "notes.md" is at: /home/dev/notes.md]',
      '[Attached folder "art" is at: /home/dev/art]',
    ],
  );
});
