import { useAtomValue } from "@effect/atom-react";
import type { Thread } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { threadActivityAtom, threadsAtom } from "./atoms.ts";
import { useMessages } from "./i18n/runtime.ts";
import { CircleAlert, CircleCheck, CirclePause, LoaderCircle, Pause } from "./icons.tsx";
import { threadStatus } from "./threadRows.ts";

export function ThreadActivity({ thread }: { thread: Thread }) {
  const t = useMessages().workspace;

  const threads = useAtomValue(threadsAtom(thread.projectId), (result) =>
    AsyncResult.isSuccess(result) ? result.value : undefined,
  );
  const activity = useAtomValue(threadActivityAtom, (result) =>
    AsyncResult.isSuccess(result)
      ? threadStatus(thread.id, threads ?? [], result.value.threads)
      : undefined,
  );
  if (thread.paused)
    return (
      <span className="thread-status" title={t.paused}>
        <Pause size={14} />
        <span>{t.paused}</span>
      </span>
    );
  if (activity === "waiting")
    return (
      <span className="thread-status text-warning" title={t.approval}>
        <CirclePause size={14} />
        <span>{t.approval}</span>
      </span>
    );
  if (activity === "failed")
    return (
      <span className="thread-status text-danger" title={t.failed}>
        <CircleAlert size={14} />
        <span>{t.failed}</span>
      </span>
    );
  if (activity === "working")
    return (
      <span className="thread-status text-ember" title={t.working}>
        <LoaderCircle size={14} className="motion-safe:animate-spin" />
        <span>{t.working}</span>
      </span>
    );
  if (activity === "done")
    return (
      <span className="thread-status text-success" title={t.done}>
        <CircleCheck size={14} />
        <span>{t.done}</span>
      </span>
    );
  return null;
}
