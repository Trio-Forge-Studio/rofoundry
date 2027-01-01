import { useAtom, useAtomValue } from "@effect/atom-react";
import type { Project, ProjectId } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { LoaderCircle, Pause, Play } from "./icons.tsx";
import { useState } from "react";
import { pauseProjectAtom, studioAtom, threadActivityAtom, threadsAtom } from "./atoms.ts";
import { Modal } from "./Dialogs.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { Button, IconButton } from "./ui/button.tsx";

/** The project counts as paused while its agents are still stopping or starting again. */
export const useProjectPaused = ({ id, paused }: Project) =>
  useAtomValue(pauseProjectAtom(id), ({ waiting }) => waiting || paused);

function useRunning(id: ProjectId) {
  const agents = useAtomValue(threadActivityAtom, (state) => {
    const counts = AsyncResult.isSuccess(state) ? state.value.projects[id] : undefined;
    return (counts?.working ?? 0) + (counts?.waiting ?? 0);
  });
  const threads = useAtomValue(threadsAtom(id));
  const sessions = useAtomValue(studioAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.sessions : [],
  );
  const own = new Set(
    AsyncResult.isSuccess(threads) ? threads.value.map((thread) => thread.id) : [],
  );
  const studios = sessions.filter(
    ({ threadId, phase }) => phase !== "queued" && own.has(threadId),
  ).length;
  return { agents, studios };
}

export function PauseDialog({
  project,
  dismiss,
  nested = false,
}: {
  readonly project: Project;
  readonly dismiss: () => void;
  readonly nested?: boolean;
}) {
  const { performance: t, threads } = useMessages();
  const [, setPaused] = useAtom(pauseProjectAtom(project.id));
  const { agents, studios } = useRunning(project.id);
  const facts = [agents && t.agents(agents), studios && t.studios(studios)].filter(Boolean);
  return (
    <Modal
      open
      nested={nested}
      title={t.confirm(project.name)}
      icon={<Pause size={16} />}
      dismiss={dismiss}
    >
      <div className="space-y-4 p-5">
        {facts.length > 0 && <p>{facts.join(" · ")}</p>}
        {studios > 0 && <p className="text-warning">{threads.saveEdits}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={dismiss}>{threads.cancel}</Button>
          <Button
            variant="primary"
            onClick={() => {
              setPaused(true);
              dismiss();
            }}
          >
            {t.pause}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function PauseButton({
  project,
  compact = false,
}: {
  readonly project: Project;
  readonly compact?: boolean;
}) {
  const t = useMessages().performance;
  const [{ waiting }, setPaused] = useAtom(pauseProjectAtom(project.id));
  const { agents, studios } = useRunning(project.id);
  const [confirming, setConfirming] = useState(false);
  const paused = project.paused;
  const label = (paused ? t.resumeProject : t.pauseProject)(project.name);
  const ask = !paused && agents + studios > 0;
  const Icon = waiting ? LoaderCircle : paused ? Play : Pause;
  const icon = <Icon size={15} className={waiting ? "motion-safe:animate-spin" : undefined} />;
  const action = {
    type: "button",
    "aria-label": label,
    title: label,
    "aria-haspopup": ask ? "dialog" : undefined,
    disabled: waiting,
    onClick: () => (ask ? setConfirming(true) : setPaused(!paused)),
  } as const;
  return (
    <>
      {compact ? (
        <IconButton {...action}>{icon}</IconButton>
      ) : (
        <Button {...action} variant={paused ? "primary" : "secondary"}>
          {icon}
          <span>{paused ? t.resume : t.pause}</span>
        </Button>
      )}
      {confirming && (
        <PauseDialog project={project} nested={compact} dismiss={() => setConfirming(false)} />
      )}
    </>
  );
}

/** Why the last pause or resume did not finish, such as a Studio that stayed open. */
export function PauseError({ project }: { readonly project: Project }) {
  const t = useMessages().workspace;
  const [request, setPaused] = useAtom(pauseProjectAtom(project.id));
  if (!AsyncResult.isFailure(request) || request.waiting) return null;
  const error = Cause.squash(request.cause);
  return (
    <div
      role="alert"
      className="flex items-center gap-3 border-b border-line px-4 py-2 text-danger"
    >
      <span className="min-w-0 flex-1 wrap-anywhere">
        {project.name} · {error instanceof Error ? error.message : t.serverError}
      </span>
      <Button onClick={() => setPaused(project.paused)}>{t.retry}</Button>
    </div>
  );
}
