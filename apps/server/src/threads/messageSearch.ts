import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type { ProjectId, ThreadId } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import type { Fragment } from "effect/sql/Statement";

/** What one statement may read. It holds the event loop, and every agent stream, until it returns. */
const sliceBytes = 1024 * 1024;
/** What it costs to reach a turn, whatever its length. */
const turnBytes = 8 * 1024;

interface Turn {
  readonly row: number;
  readonly threadId: ThreadId;
  /** The length of the stored replies, 0 until the turn is read. */
  readonly bytes: number;
}
type Searched = Turn & { readonly snippet: string | null };

/**
 * Finds the threads whose prompts or replies contain the query, each with its first matching
 * prompt or else its first matching reply. It reads in slices, so that other work runs in between
 * and an interrupted search stops early.
 */
export const searchMessages = Effect.fnUntraced(
  function* (sqlite: SqliteClient.SqliteClient, projectId: ProjectId, query: string) {
    const found = new Map<ThreadId, string>();
    const scan = Effect.fnUntraced(function* <E>(
      turns: ReadonlyArray<Turn>,
      read: (slice: ReadonlyArray<Turn>) => Effect.Effect<ReadonlyArray<Searched>, E>,
    ) {
      const searched: Searched[] = [];
      for (let next = 0; next < turns.length;) {
        yield* Effect.yieldNow;
        const slice: Turn[] = [];
        for (let bytes = 0; next < turns.length && bytes < sliceBytes; next++) {
          const turn = turns[next]!;
          if (found.has(turn.threadId)) continue;
          slice.push(turn);
          bytes += turnBytes + turn.bytes;
        }
        if (!slice.length) break;
        for (const turn of yield* read(slice)) {
          searched.push(turn);
          if (turn.snippet !== null && !found.has(turn.threadId))
            found.set(turn.threadId, turn.snippet);
        }
      }
      return searched;
    });
    const select = (slice: ReadonlyArray<Turn>, bodies: Fragment) => sqlite<Searched>`
      SELECT t.rowid AS row, t.threadId, coalesce(octet_length(t.result), 0) AS bytes, (
        SELECT CASE WHEN pos <= 32 THEN substr(body, 1, 112)
                    ELSE '…' || substr(body, pos - 18, 112) END
        FROM (SELECT body, instr(lower(body), lower(${query})) AS pos FROM (${bodies}))
        WHERE pos > 0 LIMIT 1
      ) AS snippet
      FROM json_each(${JSON.stringify(slice.map(({ row }) => row))}) s
      CROSS JOIN turns t ON t.rowid = s.value`;

    const turns = Map.groupBy(
      yield* sqlite<Turn>`
        SELECT t.rowid AS row, t.threadId, 0 AS bytes
        FROM threads h JOIN turns t ON t.threadId = h.id
        WHERE h.projectId = ${projectId} ORDER BY t.threadId, t.createdAt, t.rowid`,
      ({ threadId }) => threadId,
    );
    // Every thread's first turn goes first: a common word is often there, and a thread needs no
    // reads after its match. The rest stays by thread, which reads faster from a cold disk.
    const threads = Array.from(turns.values());
    const prompts = yield* scan(
      [...threads.map((all) => all[0]!), ...threads.flatMap((all) => all.slice(1))],
      (slice) => sqlite`${select(slice, sqlite`SELECT t.prompt AS body`)} ORDER BY s.key`,
    );
    // A match is also in the stored text, written as JSON writes it, so the other turns need no
    // parsing. SQLite does the folding and quoting here so that both checks read the query alike.
    const [quoted] = yield* sqlite<{ text: string }>`SELECT json_quote(lower(${query})) AS text`;
    const stored = quoted!.text.slice(1, -1);
    yield* scan(
      prompts.filter(({ bytes }) => bytes > 0),
      (slice) =>
        sqlite`${select(
          slice,
          sqlite`
          SELECT json_extract(m.value, '$.text') AS body
          FROM json_each(CASE WHEN json_valid(t.result) THEN t.result ELSE '[]' END) m
          WHERE m.type = 'object' AND json_extract(m.value, '$.kind') = 'assistant'`,
        )} WHERE instr(lower(t.result), ${stored}) > 0 ORDER BY s.key`,
    );
    // A deleted turn's rowid can pass to another project during the search, so keep only these threads.
    return Array.from(turns.keys()).flatMap((id) => {
      const snippet = found.get(id);
      return snippet === undefined ? [] : [{ id, snippet }];
    });
  },
  // A span per slice would crowd the others out of the trace history.
  Effect.withTracerEnabled(false),
);
