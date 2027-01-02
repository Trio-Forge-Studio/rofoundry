import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import type { Project } from "@rofoundry/contracts";
import { type GameConnectionProblem, gameKeyScopes } from "@rofoundry/contracts/ipc";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";
import { gameStatusAtom, projectsAtom, projectUpdates } from "../atoms.ts";
import { Modal } from "../Dialogs.tsx";
import { type Messages, useMessages } from "../i18n/runtime.ts";
import { ArrowUpRight, Gamepad2, LoaderCircle } from "../icons.tsx";
import { Button, buttonVariants } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { WebLink } from "../WebLink.tsx";

const credentials = "https://create.roblox.com/dashboard/credentials";

function problemText(
  t: Messages["projects"]["roblox"],
  problem: GameConnectionProblem,
  projects: readonly Project[],
) {
  if (problem.reason === "scopes")
    return [
      problem.tooWide && t.problems.tooWide,
      problem.missing.length > 0 && t.problems.scopes(problem.missing.join(", ")),
    ]
      .filter(Boolean)
      .join(" ");
  if (problem.reason === "taken") {
    const owner = projects.find(({ game }) => game?.universeId === problem.universeId);
    return t.problems.taken(owner?.name ?? "");
  }
  return t.problems[problem.reason];
}

function ConnectionDialog({
  project,
  connected,
  dismiss,
}: {
  project: Project;
  /** Runs after a key was saved, which can leave the game as it was. */
  connected: () => void;
  dismiss: () => void;
}) {
  const messages = useMessages();
  const t = messages.projects.roblox;
  const projects = AsyncResult.getOrElse(useAtomValue(projectsAtom), (): readonly Project[] => []);
  const save = useAtomSet(projectUpdates(project.id).game, { mode: "promiseExit" });
  const refresh = useAtomRefresh(projectsAtom);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function connect(apiKey: string) {
    const result = await window.rofoundry.connectGame({
      projectId: project.id,
      action: {
        type: "connect",
        apiKey,
        taken: projects.flatMap(({ id, game }) =>
          game && id !== project.id ? [game.universeId] : [],
        ),
      },
    });
    if (!result) return messages.projects.settingsError;
    if (!result.ok) return problemText(t, result, projects);
    return Exit.isSuccess(await save(result.game)) ? "" : messages.projects.settingsError;
  }
  async function disconnect() {
    // The game goes first: a key without a game is unused, and a game without its key asks for one.
    if (Exit.isFailure(await save(null))) return messages.projects.settingsError;
    const result = await window.rofoundry.connectGame({
      projectId: project.id,
      action: { type: "forget" },
    });
    return result && !result.ok ? problemText(t, result, projects) : "";
  }
  async function run(task: () => Promise<string>) {
    setBusy(true);
    setError("");
    const problem = await task().catch(() => messages.projects.settingsError);
    setBusy(false);
    setError(problem);
    refresh();
    if (problem) return;
    connected();
    dismiss();
  }

  return (
    <Modal
      open
      dismiss={dismiss}
      busy={busy}
      icon={<Gamepad2 size={18} />}
      title={project.game?.name ?? t.connectGame}
    >
      <form
        className="space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          const apiKey = new FormData(event.currentTarget).get("apiKey");
          if (busy || typeof apiKey !== "string") return;
          const key = apiKey.trim();
          if (/^[!-~]{1,4096}$/.test(key)) void run(() => connect(key));
          else setError(t.problems.invalid);
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold">{t.limit}</p>
          <WebLink
            href={credentials}
            text={t.createKey}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            {t.createKey}
            <ArrowUpRight size={14} />
          </WebLink>
        </div>
        <ul className="divide-y divide-line rounded-lg border border-line text-xs select-text">
          {Object.entries(gameKeyScopes).map(([name, operations]) => (
            <li key={name} className="flex justify-between gap-3 px-3 py-2">
              <code className="min-w-0 wrap-anywhere">{name}</code>
              <span className="shrink-0 text-muted">{operations.join(", ")}</span>
            </li>
          ))}
        </ul>
        <label className="block">
          {t.key}
          <Input
            className="mt-2 block w-full"
            type="password"
            name="apiKey"
            autoComplete="new-password"
            spellCheck={false}
            placeholder={t.pasteKey}
            readOnly={busy}
            required
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-raised px-3 py-2 text-raised-ink">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          {project.game && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto"
              disabled={busy}
              onClick={() => void run(disconnect)}
            >
              {t.disconnect}
            </Button>
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy && <LoaderCircle className="animate-spin" size={14} />}
            {project.game ? t.replaceKey : t.connect}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Connects the project to its game on Roblox, and shows that game once it is connected. */
export function RobloxConnection({ project }: { project: Project }) {
  const t = useMessages().projects.roblox;
  const [open, setOpen] = useState(false);
  const { game } = project;
  const read = gameStatusAtom(project.id)(game?.universeId ?? null);
  const answer = useAtomValue(read);
  const retry = useAtomRefresh(read);
  const status = AsyncResult.isSuccess(answer) && !answer.waiting ? answer.value : null;
  const offline = status?.ok === false && status.reason === "offline";
  const refused = status?.ok === false && !offline;
  const detail = !game
    ? t.notConnected
    : !status
      ? t.checking
      : status.ok
        ? [status.isPublic ? t.public : t.private, status.voice ? t.voiceOn : t.voiceOff].join(
            " · ",
          )
        : offline
          ? t.problems.offline
          : t.keyRefused;
  return (
    <section
      aria-label="Roblox"
      className="mt-2.5 flex flex-wrap items-center gap-3 rounded-2xl bg-panel px-4 py-3 text-panel-ink shadow-lift"
    >
      <span className="text-muted" aria-hidden>
        <Gamepad2 size={20} />
      </span>
      <div className="min-w-32 flex-1">
        <strong className="block truncate font-semibold">{game?.name ?? "Roblox"}</strong>
        <p role="status" className="text-xs text-muted">
          {detail}
        </p>
      </div>
      {offline && (
        <Button variant="ghost" onClick={retry}>
          {t.retry}
        </Button>
      )}
      {game && !refused && (
        <>
          <Button variant="ghost" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {t.manage}
          </Button>
          <WebLink
            href={`https://www.roblox.com/games/${game.placeId}`}
            text={t.play}
            className={buttonVariants()}
          >
            {t.play}
            <ArrowUpRight size={14} />
          </WebLink>
        </>
      )}
      {(!game || refused) && (
        <Button variant="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {game ? t.replaceKey : t.connect}
        </Button>
      )}
      {open && (
        <ConnectionDialog project={project} connected={retry} dismiss={() => setOpen(false)} />
      )}
    </section>
  );
}
