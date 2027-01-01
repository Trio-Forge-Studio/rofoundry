import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { syncBuild } from "../wsl/LinuxStudio.ts";
import { build } from "./Build.ts";
import { make } from "./Gateway.ts";

const tools = vi.hoisted(() => ({ env: {} as NodeJS.ProcessEnv }));
vi.mock("../toolchain/Toolchain.ts", () => ({
  prepare: () => Effect.succeed({ bun: process.execPath, env: tools.env }),
}));
vi.mock("../art/Store.ts", () => ({ syncArt: () => Effect.succeed([]) }));
vi.mock("../wsl/LinuxStudio.ts", () => ({ syncBuild: vi.fn(async () => undefined) }));

/** Runs Node in place of Bun, with a script that answers for the linter and the compiler. */
async function toolchain(script: string) {
  const folder = await mkdtemp(join(tmpdir(), "rofoundry-build-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, "tool.cjs"), script + "\nprocess.exit();");
  const file = join(folder, "tool.cjs").replaceAll("\\", "/");
  tools.env = { ...process.env, NODE_OPTIONS: `--require "${file}"` };
  return folder;
}
const passes = `
  const lint = process.argv.join(" ").includes("oxlint");
  require("node:fs").writeSync(1, JSON.stringify(
    lint ? { number_of_files: 3, diagnostics: [] } : { ok: true, data: { errors: 0, diagnostics: [] } },
  ));`;

it("names the steps that crashed before they printed a report", async () => {
  const folder = await toolchain('console.error("private detail"); process.exitCode = 1;');
  const result = await Effect.runPromise(build(folder, folder));
  expect(result).toMatchObject({
    isError: true,
    structuredContent: {
      ok: false,
      errors: [
        { stage: "lint", message: "Lint failed or found no source files." },
        { stage: "compile", message: "Compilation failed without a diagnostic." },
      ],
    },
  });
  expect(JSON.stringify(result)).not.toContain("private detail");
});

it("tells the agent that the Studio sync failed", async () => {
  const folder = await toolchain(passes);
  vi.mocked(syncBuild).mockRejectedValueOnce(new Error("private detail"));
  const answer = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const gateway = yield* make(folder, []);
        const { url, token } = gateway.issue({ threadId: "one", folder });
        return yield* Effect.promise(async () => {
          const response = await fetch(url, {
            method: "POST",
            headers: {
              accept: "application/json, text/event-stream",
              "content-type": "application/json",
              authorization: "Bearer " + token,
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: "build", arguments: {} },
            }),
          });
          return response.json();
        });
      }),
    ),
  );
  expect(answer).toMatchObject({
    result: {
      isError: true,
      structuredContent: {
        message: "Studio sync failed. Check the build and reopen Studio.",
      },
    },
  });
});
