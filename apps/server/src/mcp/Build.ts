import { adopt, heavyTask } from "../resources/Workload.ts";
import { syncArt } from "../art/Store.ts";
import { syncBuild } from "../wsl/LinuxStudio.ts";
import { execFile } from "node:child_process";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { problem } from "../threads/Conversation.ts";
import * as Toolchain from "../toolchain/Toolchain.ts";
import * as BuildCache from "./BuildCache.ts";

const position = { line: Schema.Int, column: Schema.Int };
const diagnostic = { message: Schema.String, code: Schema.optionalKey(Schema.String) };
const lintReport = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      number_of_files: Schema.Int,
      diagnostics: Schema.Array(
        Schema.Struct({
          ...diagnostic,
          filename: Schema.String,
          labels: Schema.Array(Schema.Struct({ span: Schema.Struct(position) })),
        }),
      ),
    }),
  ),
);
const compiled = Schema.Struct({
  sessionId: Schema.optionalKey(Schema.String),
  errors: Schema.Int,
  diagnostics: Schema.Array(
    Schema.Struct({
      ...diagnostic,
      file: Schema.optionalKey(Schema.String),
      line: Schema.optionalKey(Schema.Int),
      column: Schema.optionalKey(Schema.Int),
      severity: Schema.String,
    }),
  ),
});
const compileReport = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ ok: Schema.Literal(true), data: compiled }),
      Schema.Struct({ ok: Schema.Literal(false), error: Schema.Struct({ details: compiled }) }),
    ]),
  ),
);

const execute = (
  tools: Effect.Success<ReturnType<typeof Toolchain.prepare>>,
  cwd: string,
  args: string[],
) =>
  Effect.callback<{ stdout: string; success: boolean }>((resume, signal) => {
    adopt(
      execFile(
        tools.bun,
        args,
        { cwd, env: tools.env, windowsHide: true, timeout: 180_000, signal },
        (error, stdout) =>
          resume(Effect.succeed({ stdout: stdout.trim(), success: error === null })),
      ),
      cwd,
    );
  });

const check = Effect.fn("Build.check")(function* (dataDirectory: string, folder: string) {
  const tools = yield* Toolchain.prepare(dataDirectory, folder);
  const lint = yield* execute(tools, folder, [
    "x",
    "--no-install",
    "oxlint",
    "--config",
    ".oxlintrc.json",
    "--deny-warnings",
    "--format",
    "json",
    "src",
  ]);
  // A crash or a timeout prints no report. The checks below then say which step failed.
  const report = yield* lintReport(lint.stdout).pipe(
    Effect.orElseSucceed(() => ({ number_of_files: 0, diagnostics: [] })),
  );
  const compile = yield* execute(tools, folder, ["x", "forge", "compile", "--json"]);
  const session = yield* BuildCache.session(folder);
  const result = yield* compileReport(compile.stdout.split("\n").at(-1)).pipe(
    Effect.orElseSucceed(() => ({
      ok: false as const,
      error: { details: { errors: 0, diagnostics: [] } },
    })),
  );
  const data: typeof compiled.Type = result.ok ? result.data : result.error.details;
  const errors: Schema.JsonObject[] = [
    ...report.diagnostics.map(({ filename, labels, ...issue }) => ({
      stage: "lint",
      file: filename,
      ...labels[0]?.span,
      ...issue,
    })),
    ...data.diagnostics
      .filter((d) => d.severity === "error")
      .map((issue) => Object.assign({ stage: "compile" }, issue)),
  ];
  if (report.number_of_files === 0 || (!lint.success && !report.diagnostics.length))
    errors.push({ stage: "lint", message: "Lint failed or found no source files." });
  if (
    (!compile.success || !result.ok || data.errors > 0) &&
    !errors.some((e) => e.stage === "compile")
  )
    errors.push({ stage: "compile", message: "Compilation failed without a diagnostic." });
  return {
    errors,
    filesLinted: report.number_of_files,
    // A session that ended since cannot vouch for its answer, so no later build may match it.
    session: data.sessionId && (session?.startsWith(data.sessionId) ? session : "ended"),
  };
}, heavyTask);

interface Worktree {
  readonly gate: Semaphore.Semaphore;
  passed: BuildCache.Passed | undefined;
}
const worktrees = new Map<string, Worktree>();
const stateOf = (folder: string) => {
  const state = worktrees.get(folder) ?? { gate: Semaphore.makeUnsafe(1), passed: undefined };
  worktrees.set(folder, state);
  return state;
};

/** Compiles and lints a worktree, or repeats the last pass if nothing it depends on changed. */
export const build = Effect.fn("Build.build")(function* (dataDirectory: string, folder: string) {
  // A new worktree has the art sources of its branch, and Studio needs the files made from them.
  const warnings = yield* syncArt(folder);
  const state = stateOf(folder);
  const { errors, filesLinted } = yield* Effect.gen(function* () {
    const scan = BuildCache.scan(dataDirectory, folder).pipe(Effect.orElseSucceed(() => undefined));
    const before = yield* scan;
    const { passed } = state;
    const same =
      passed &&
      before &&
      (yield* BuildCache.reuse(folder, passed, before).pipe(Effect.orElseSucceed(() => undefined)));
    if (same) {
      state.passed = same;
      return { errors: [], filesLinted: same.filesLinted };
    }
    const result = yield* check(dataDirectory, folder);
    if (result.errors.length || !before) return result;
    const after = yield* scan;
    if (after)
      state.passed = yield* BuildCache.record(folder, before, after, passed, result).pipe(
        Effect.orElseSucceed(() => undefined),
      );
    return result;
  }).pipe(state.gate.withPermits(1));
  if (!errors.length)
    yield* Effect.tryPromise({
      try: () => syncBuild(folder),
      catch: () => problem("Studio sync failed. Check the build and reopen Studio."),
    });
  return {
    isError: errors.length > 0,
    structuredContent: {
      ok: errors.length === 0,
      filesLinted,
      errors,
      ...(warnings.length ? { warnings } : {}),
    },
  };
});
