import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { locate, read } from "./FilePreviews.ts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const image = { kind: "image", url: "data:image/png;base64," + png.toString("base64") } as const;

const temporaryFolder = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "rofoundry-previews-"))),
  (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
);

it.effect(
  "finds the file a reply means by a path, a name or a folder it gave before",
  () =>
    Effect.gen(function* () {
      const home = yield* temporaryFolder;
      const worktree = join(home, "worktree");
      const sheets = join(home, "sheets");
      yield* Effect.promise(async () => {
        await mkdir(join(worktree, "src", "a"), { recursive: true });
        await mkdir(join(worktree, "src", "b"));
        await mkdir(sheets);
        await writeFile(join(sheets, "dragons.png"), png);
        await writeFile(join(worktree, "src", "a", "Coins.luau"), "return 1\n");
        await writeFile(join(worktree, "src", "a", "init.luau"), "return 2\n");
        await writeFile(join(worktree, "src", "b", "init.luau"), "return 3\n");
        await writeFile(join(worktree, "save.dat"), Buffer.from([1, 0, 2]));
        execFileSync("git", ["init", "--quiet"], { cwd: worktree, windowsHide: true });
      });
      assert.deepStrictEqual(yield* read(worktree, join(sheets, "dragons.png"), []), image);
      assert.deepStrictEqual(yield* read(worktree, "dragons.png", ["src", sheets]), image);
      yield* Effect.flip(read(worktree, "dragons.png", []));

      const coins = { kind: "text", text: "return 1\n" } as const;
      assert.deepStrictEqual(yield* read(worktree, "src/a/Coins.luau", []), coins);
      assert.deepStrictEqual(yield* read(worktree, "Coins.luau", []), coins);
      assert.deepStrictEqual(yield* read(worktree, "b/init.luau", []), {
        kind: "text",
        text: "return 3\n",
      });
      // Two files have this name, so the hub does not guess.
      yield* Effect.flip(read(worktree, "init.luau", []));
      yield* Effect.flip(read(worktree, "save.dat", []));
      yield* Effect.flip(read(worktree, "src", []));
    }).pipe(Effect.scoped),
  30_000,
);

it("reads Git Bash paths on Windows and refuses a network path", () => {
  const windows = { windows: true, linux: false, temporary: "C:\\Temp" };
  const at = (path: string) => locate("D:\\game", path, windows);
  assert.strictEqual(at("/tmp/sheets/a.png"), "C:\\Temp\\sheets\\a.png");
  assert.strictEqual(at("/d/art/a.png"), "D:\\art\\a.png");
  assert.strictEqual(at("src/a.png"), "D:\\game\\src\\a.png");
  assert.strictEqual(at("C:/art/a.png"), "C:\\art\\a.png");
  for (const path of ["\\\\evil\\share\\a.png", "//evil/share/a.png", "\\\\?\\UNC\\evil\\s\\a.png"])
    assert.strictEqual(at(path), undefined);

  const wsl = { windows: false, linux: true };
  assert.strictEqual(locate("/home/dev/game", "C:\\art\\a.png", wsl), "/mnt/c/art/a.png");
  assert.strictEqual(locate("/home/dev/game", "/tmp/a.png", wsl), "/tmp/a.png");
});
