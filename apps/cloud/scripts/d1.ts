import { Schema } from "effect";
import { databaseName } from "../runtime.ts";

export interface Statement {
  sql: string;
  params: readonly unknown[];
}

const Databases = Schema.Struct({
  result: Schema.Array(Schema.Struct({ uuid: Schema.String, name: Schema.String })),
});
const Changed = Schema.Struct({
  result: Schema.Tuple([Schema.Struct({ meta: Schema.Struct({ changes: Schema.Int }) })]),
});

/** Runs one statement on a deployed stage's database through Cloudflare's D1 API, and counts the rows it changed. */
export async function runOnStage(statement: Statement) {
  const [stage, account, token] = ["ALCHEMY_STAGE", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]
    .map((name) => process.env[name])
    .map((value) => value ?? "");
  if (!stage || !account || !token)
    throw new Error("Set ALCHEMY_STAGE, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.");
  const api = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database`;
  const call = async <S extends Schema.Decoder<unknown>>(schema: S, url: string, body?: object) => {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Cloudflare answered ${response.status} for ${url}`);
    return Schema.decodeUnknownSync(schema)(await response.json());
  };
  const name = databaseName(stage);
  const listed = await call(Databases, `${api}?name=${encodeURIComponent(name)}`);
  const database = listed.result.find((entry) => entry.name === name);
  if (!database) throw new Error(`Found no database named ${name} in this account.`);
  const changed = await call(Changed, `${api}/${database.uuid}/query`, statement);
  return changed.result[0].meta.changes;
}

/** The command line of a script that takes one email and runs one statement for it. */
export async function emailCommand(
  script: string,
  statement: (email: string) => Statement,
  done: (email: string) => string,
  unchanged: (email: string) => string,
) {
  const [email, ...rest] = process.argv.slice(2);
  if (!email || rest.length) {
    console.error(`Usage: ${script} <email>`);
    process.exitCode = 1;
    return;
  }
  try {
    console.log((await runOnStage(statement(email))) > 0 ? done(email) : unchanged(email));
  } catch (error) {
    console.error("Failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
