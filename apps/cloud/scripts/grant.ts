import { hubProduct } from "@rofoundry/contracts/cloud";
import { Schema } from "effect";
import { databaseName } from "../runtime.ts";

/**
 * A license with no payment, for the owner, a tester or a gift. It changes nothing when the
 * email has no account or the account already owns the license. The Stripe webhook finds rows
 * by the entitlement id in a payment's metadata, so it never touches this one.
 */
export function grantStatement(email: string, now = Date.now()) {
  return {
    sql: `INSERT INTO entitlement (id, userId, product, status, createdAt, updatedAt)
SELECT ?, id, ?, 'active', ?, ? FROM user
WHERE email = ? AND NOT EXISTS (
  SELECT 1 FROM entitlement WHERE userId = user.id AND product = ? AND status = 'active'
)`,
    params: [crypto.randomUUID(), hubProduct, now, now, email.trim().toLowerCase(), hubProduct],
  };
}

const Databases = Schema.Struct({
  result: Schema.Array(Schema.Struct({ uuid: Schema.String, name: Schema.String })),
});
const Changed = Schema.Struct({
  result: Schema.Tuple([Schema.Struct({ meta: Schema.Struct({ changes: Schema.Int }) })]),
});

// Runs the grant on a deployed stage's database through Cloudflare's D1 API.
async function grant(email: string) {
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
  const changed = await call(Changed, `${api}/${database.uuid}/query`, grantStatement(email));
  return changed.result[0].meta.changes > 0;
}

if (import.meta.main) {
  const [email, ...rest] = process.argv.slice(2);
  if (!email || rest.length) {
    console.error("Usage: grant.ts <email>");
    process.exitCode = 1;
  } else {
    try {
      console.log(
        (await grant(email))
          ? `Granted the license to ${email}.`
          : `Nothing changed: ${email} has no account or already owns the license.`,
      );
    } catch (error) {
      console.error("Grant failed:", error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
