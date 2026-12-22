import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";

const pending = Atom.make(() => new Map<string, string | null>()).pipe(Atom.keepAlive);
export const workspaceSaveFailed = Atom.make(false).pipe(Atom.keepAlive);

export function readWorkspaceValue<A>(
  key: string,
  schema: Schema.Decoder<A>,
  changes?: ReadonlyMap<string, string | null>,
) {
  try {
    const saved = changes?.has(key)
      ? changes.get(key)
      : globalThis.window?.localStorage.getItem(key);
    if (saved == null) return undefined;
    return Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(schema))(saved));
  } catch {
    return undefined;
  }
}

export function workspaceValue<A>(key: string, schema: Schema.Decoder<A>, load = true) {
  return Atom.writable<A | undefined, A | undefined>(
    (get) => (load ? readWorkspaceValue(key, schema, get.once(pending)) : undefined),
    (ctx, value) => {
      ctx.setSelf(value);
      const changes = ctx.get(pending);
      const data = value === undefined ? null : JSON.stringify(value);
      try {
        if (data === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, data);
        changes.delete(key);
      } catch {
        changes.set(key, data);
      }
      ctx.set(workspaceSaveFailed, changes.size > 0);
    },
  );
}

/** Removes every value whose key names one of these projects or threads. */
export function forgetWorkspaceValues(registry: AtomRegistry.AtomRegistry, ids: readonly string[]) {
  const changes = registry.get(pending);
  const forgotten = (key: string) => ids.some((id) => key.includes(id));
  for (const key of changes.keys()) if (forgotten(key)) changes.delete(key);
  registry.set(workspaceSaveFailed, changes.size > 0);
  for (const key of Object.keys(window.localStorage))
    if (forgotten(key)) window.localStorage.removeItem(key);
}
