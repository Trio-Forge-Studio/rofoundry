/**
 * Measures how long the model works in a turn: the time since the turn started, less the time
 * while at least one tool runs or waits for approval.
 */
export function modelClock(now: () => number = performance.now.bind(performance)) {
  const started = now();
  const open = new Set<string>();
  let paused = 0;
  let pausedAt = 0;
  return {
    toolStarted(id: string) {
      if (!open.size) pausedAt = now();
      open.add(id);
    },
    toolCompleted(id: string) {
      if (open.delete(id) && !open.size) paused += now() - pausedAt;
    },
    ms() {
      const time = now();
      return Math.max(0, Math.round(time - started - paused - (open.size ? time - pausedAt : 0)));
    },
  };
}
