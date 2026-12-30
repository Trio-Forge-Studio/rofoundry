import { resolve } from "node:path";
import { makeD1MigrationExecutor } from "@alchemy.run/cloudflare/D1/ApplyMigrations";
import {
  getCompatibility,
  getToolingCompatibility,
} from "@alchemy.run/cloudflare/Workers/Compatibility";
import {
  WorkerBundle,
  workerBundleOptions,
} from "@alchemy.run/cloudflare/Workers/Sources/Rolldown";
import {
  MigrationError,
  normalizeMigrationsInput,
  runMigrations,
} from "@alchemy.run/sql/Migrations";
import { splitSqliteStatements } from "@alchemy.run/sql/SqlFile";
import { PlatformServices } from "alchemy/Util/PlatformServices";
import { Effect } from "effect";
import type { Miniflare } from "miniflare";
import type { BuiltWorker } from "./local.ts";
import { compatibility, main, migrations } from "./runtime.ts";

const props = { main: resolve(import.meta.dirname, main), compatibility, isExternal: true };

/** Bundles the Worker as a deploy does. */
export async function bundleWorker(): Promise<typeof BuiltWorker.Type> {
  const { date, flags } = getCompatibility(props);
  const { files } = await Effect.runPromise(
    Effect.gen(function* () {
      const bundler = yield* WorkerBundle;
      return yield* bundler.build(
        workerBundleOptions({
          id: "Cloud",
          props,
          compatibility: getToolingCompatibility({ date, flags }, props.main),
          stack: { name: "Rofoundry", stage: "dev_local" },
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(PlatformServices)),
  );
  return {
    date,
    flags,
    mainModule: files[0].path,
    modules: Object.fromEntries(
      files
        .filter((file) => !file.path.endsWith(".map"))
        .map(({ path, content }) => [
          path,
          {
            type: "esm" as const,
            contents: typeof content === "string" ? content : new TextDecoder().decode(content),
          },
        ]),
    ),
  };
}

/** Applies every migration to a local Worker's databases. */
export async function migrate(worker: Miniflare) {
  const apply = async (binding: string, directory: string) => {
    const db = await worker.getD1Database(binding);
    const executor = makeD1MigrationExecutor((sql) =>
      Effect.tryPromise({
        try: async () => ({
          result: await db.batch(
            splitSqliteStatements(sql).map((statement) => db.prepare(statement)),
          ),
        }),
        catch: (cause) => new MigrationError({ message: "Local D1 query failed", cause }),
      }),
    );
    await Effect.runPromise(
      runMigrations({
        input: normalizeMigrationsInput(resolve(import.meta.dirname, directory)),
        stamped: {},
        withExecutor: (run) => run(executor),
      }).pipe(Effect.provide(PlatformServices)),
    );
  };
  await Promise.all([apply("DB", migrations), apply("CATALOG", "./catalog")]);
}
