import {
  type GameConnection,
  type GameConnectionProblem,
  type GameConnectionResult,
  gameKeyScopes,
} from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { readKey, removeKey, writeKey } from "./Keys.ts";

const origin = "https://apis.roblox.com";

const KeyReport = Schema.Struct({
  enabled: Schema.Boolean,
  expired: Schema.Boolean,
  scopes: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      operations: Schema.Array(Schema.String),
      /** The games the scope covers, or "*" for every game. An asset scope has none. */
      universeIds: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  ),
});
type KeyReport = typeof KeyReport.Type;

const Universe = Schema.Struct({
  displayName: Schema.NonEmptyString,
  rootPlace: Schema.String.check(Schema.isPattern(/^universes\/\d+\/places\/[1-9]\d*$/)),
  visibility: Schema.optionalKey(Schema.String),
  voiceChatEnabled: Schema.optionalKey(Schema.Boolean),
});

const problem = (value: GameConnectionProblem) => Effect.fail(value);

/** Roblox answers a refused key with a 4xx status. A limit or a timeout says nothing about the key. */
const ask = Effect.fnUntraced(function* <A, I>(
  schema: Schema.Codec<A, I>,
  path: string,
  init: RequestInit,
) {
  const response = yield* Effect.tryPromise({
    try: (signal) =>
      fetch(origin + path, {
        ...init,
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      }),
    catch: (): GameConnectionProblem => ({ reason: "offline" }),
  });
  if (!response.ok) {
    const refused = [400, 401, 403, 404].includes(response.status);
    return yield* problem({ reason: refused ? "invalid" : "offline" });
  }
  const unreadable = (): GameConnectionProblem => ({ reason: "offline" });
  const body: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: unreadable });
  return yield* Schema.decodeUnknownEffect(schema)(body).pipe(Effect.mapError(unreadable));
});

/** The one game that a key covers, or why Rofoundry cannot use the key. */
export function coveredGame({
  enabled,
  expired,
  scopes,
}: KeyReport): { readonly universeId: string } | GameConnectionProblem {
  if (!enabled || expired) return { reason: "inactive" };
  const missing = Object.entries(gameKeyScopes).flatMap(([name, operations]) => {
    const granted = new Set(
      scopes.filter((scope) => scope.name === name).flatMap((scope) => scope.operations),
    );
    return operations.filter((item) => !granted.has(item)).map((item) => `${name}:${item}`);
  });
  // A script that runs in the place gets every scope of the key, even one Rofoundry does not need.
  const games = new Set(scopes.flatMap((scope) => scope.universeIds ?? []));
  const [universeId] = games;
  const tooWide = games.size > 1 || universeId === "*";
  return universeId === undefined || tooWide || missing.length > 0
    ? { reason: "scopes", missing, tooWide }
    : { universeId };
}

const readGame = Effect.fnUntraced(function* (universeId: string, apiKey: string) {
  const universe = yield* ask(Universe, `/cloud/v2/universes/${universeId}`, {
    headers: { "x-api-key": apiKey },
  });
  return {
    ok: true,
    game: {
      universeId,
      placeId: universe.rootPlace.slice(universe.rootPlace.lastIndexOf("/") + 1),
      name: universe.displayName,
    },
    isPublic: universe.visibility === "PUBLIC",
    voice: universe.voiceChatEnabled ?? false,
  } satisfies GameConnectionResult;
});

export const handle = (
  dataDirectory: string,
  { projectId, action }: GameConnection,
): Effect.Effect<GameConnectionResult | null> => {
  const project = { dataDirectory, projectId };
  const storage = (): GameConnectionProblem => ({ reason: "storage" });
  return Effect.gen(function* () {
    if (action.type === "forget") {
      yield* removeKey(project).pipe(Effect.mapError(storage));
      return null;
    }
    if (action.type === "read") {
      const apiKey = yield* readKey(project).pipe(
        Effect.mapError((): GameConnectionProblem => ({ reason: "missingKey" })),
      );
      return yield* readGame(action.universeId, apiKey);
    }
    const { apiKey, taken } = action;
    const report = yield* ask(KeyReport, "/api-keys/v1/introspect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey }),
    });
    const covered = coveredGame(report);
    if ("reason" in covered) return yield* problem(covered);
    if (taken.includes(covered.universeId))
      return yield* problem({ reason: "taken", universeId: covered.universeId });
    const result = yield* readGame(covered.universeId, apiKey);
    yield* writeKey({ ...project, apiKey }).pipe(Effect.mapError(storage));
    return result;
  }).pipe(Effect.catch((reason) => Effect.succeed({ ok: false as const, ...reason })));
};
