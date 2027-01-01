import type { Thread, ThreadState } from "@rofoundry/contracts";

import { useMessages } from "./i18n/runtime.ts";
import { CircleAlert, CircleCheck, CirclePause, LoaderCircle, Pause } from "./icons.tsx";
import { requestText, toolText } from "./threadRows.ts";

/** The second line of a thread's row: what it waits for, does or left. Nothing once it is settled. */
export function ThreadActivity({
  thread,
  state,
}: {
  readonly thread: Thread;
  readonly state: ThreadState | undefined;
}) {
  const messages = useMessages();
  const t = messages.workspace;
  const show = (icon: React.ReactNode, text: string) => (
    <span className="flex min-w-0 flex-none items-center gap-1 text-xs leading-row font-medium text-sidebar-muted in-aria-[current=true]:text-inherit">
      {icon}
      <span className="truncate" title={text}>
        {text}
      </span>
    </span>
  );
  if (thread.paused) return show(<Pause size={14} />, t.paused);
  if (!state) return null;
  const { status, tool, files } = state;
  if (status === "waiting")
    return show(
      <CirclePause size={14} className="text-warning" aria-label={t.approval} />,
      tool ? requestText(tool, messages) : t.approval,
    );
  if (status === "working")
    return show(
      <LoaderCircle size={14} className="text-ember motion-safe:animate-spin" />,
      tool ? toolText(tool, messages) : t.working,
    );
  if (status === "failed")
    return show(<CircleAlert size={14} className="text-warning" />, t.turnFailed);
  return show(
    <CircleCheck size={14} className="text-success" />,
    files ? t.filesChanged(files) : t.replied,
  );
}
