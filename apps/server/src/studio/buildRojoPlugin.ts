import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import * as Effect from "effect/Effect";
import { provision, versions } from "../toolchain/Toolchain.ts";

// Rojo 7.7.1's release plugin with rbx-forge 2.4.1's ServeSession and Rofoundry's App.
const stock = {
  url: "https://github.com/rojo-rbx/rojo/releases/download/v7.7.1/Rojo.rbxm",
  hash: "50a8d83db87deab4d65fd6100eb74396de232355b1ae89c641035d02c49db6f4",
};
const folder = resolve("apps/studio-plugin/rojo");
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

assert.equal(process.platform, "win32", "Forge's model writer ships for Windows");
const work = await mkdtemp(join(tmpdir(), "rofoundry-rojo-plugin-"));
try {
  const response = await fetch(stock.url);
  assert.ok(response.ok, "Could not download " + stock.url);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(sha256(bytes), stock.hash, "Unexpected Rojo 7.7.1 plugin");
  const model = join(work, "RojoManagedPlugin.rbxm");
  await writeFile(model, bytes);
  const { env } = await Effect.runPromise(provision(work));
  await writeFile(
    join(work, "package.json"),
    JSON.stringify({ devDependencies: { "rbx-forge": versions["rbx-forge"] } }),
  );
  await promisify(execFile)("bun", ["install", "--ignore-scripts"], { cwd: work, env });
  const request = join(work, "scripts.json");
  await writeFile(
    request,
    JSON.stringify({
      addon: join(
        work,
        "node_modules/@rbx-forge/native-win32-x64-msvc/forge-native.win32-x64-msvc.node",
      ),
      model,
      scripts: await Promise.all(
        ["App", "ServeSession"].map(async (name) => ({
          path: ["Rojo", "Plugin", name],
          source: await readFile(join(folder, name + ".lua"), "utf8"),
        })),
      ),
    }),
  );
  // A child loads Forge's addon, because Windows keeps a loaded addon from being deleted.
  await promisify(execFile)(process.execPath, [
    "-e",
    'const { addon, model, scripts } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); require(addon).writeModelScriptSources(model, scripts);',
    request,
  ]);
  await copyFile(model, join(folder, "RojoManagedPlugin.rbxm"));
  console.log(sha256(await readFile(model)));
} finally {
  await rm(work, { recursive: true, force: true });
}
