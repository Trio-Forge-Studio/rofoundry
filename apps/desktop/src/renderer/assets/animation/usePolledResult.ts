import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type * as Atom from "effect/reactivity/Atom";
import type * as AsyncResult from "effect/reactivity/AsyncResult";
import { useEffect } from "react";

export function usePolledResult<A, E>(
  source: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  enabled: boolean,
) {
  const result = useAtomValue(source);
  const refresh = useAtomRefresh(source);
  useEffect(() => {
    if (!enabled || result.waiting) return undefined;
    let timer = 0;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden)
        timer = window.setTimeout(() => {
          if (!document.hidden) refresh();
        }, 2_500);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [enabled, result, refresh]);
  return result;
}
