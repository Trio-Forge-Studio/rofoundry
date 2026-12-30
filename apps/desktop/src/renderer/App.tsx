import { Toast } from "./Toast.tsx";
import { ProjectDialogs as Dialogs, FolderMenu } from "./Dialogs.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Tabs } from "@base-ui/react/tabs";
import {
  RegistryContext,
  useAtom,
  useAtomRefresh,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import type { NewProject, Project, ProjectId } from "@rofoundry/contracts";
import { ProjectError, ThreadId } from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import { workspaceValue } from "./workspaceStorage.ts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import {
  ChartNoAxesColumn,
  Gauge,
  Pause,
  RefreshCw,
  Search,
  Settings,
  Plus,
  X,
  LoaderCircle,
  Check,
  CircleCheck,
  CirclePause,
  Bot,
  CircleAlert,
} from "./icons.tsx";
import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Anvil } from "./Anvil.tsx";
import CommandPalette from "./CommandPalette.tsx";
import { useCommands } from "./keybindings/dispatcher.ts";
import { useShortcutLabels } from "./keybindings/store.ts";
import { chime, clearBadge, notificationSettings, defaultNotifications, notify } from "./alerts.ts";
import { projectView } from "./drafts.ts";
import { openThread } from "./openThread.ts";
import { LicenseGate } from "./LicenseGate.tsx";
import { ProjectMark } from "./ProjectMark.tsx";
import { DeleteDialog } from "./ProjectDeletion.tsx";
import { PauseDialog } from "./ProjectPause.tsx";
import { PerformanceDialog } from "./PerformanceDialog.tsx";
import {
  agentModelsAtom,
  engineAtom,
  createProjectAtom,
  deleteProjectAtom,
  openFolderAtom,
  setupStepAtom,
  projectAvailableAtom,
  licenseAtom,
  projectsAtom,
  pauseProjectAtom,
  markThreadSeenAtom,
  threadActivityAtom,
  threadAlertsAtom,
  updateAtom,
} from "./atoms.ts";
import { closeTab, openTab, restoreTabs } from "./projectTabs.ts";
import { threadPreferences } from "./threadPreferences.ts";
import { StarterBrick } from "./StarterBrick.tsx";
import { dictationControlAtom, voiceSettingsAtom } from "./speech/dictation.ts";
import { bindPushToTalk } from "./speech/pushToTalk.ts";

const workspaceModuleAtom = Atom.make(Effect.promise(() => import("./Workspace.tsx"))).pipe(
  Atom.keepAlive,
);
const FileIconSprite = lazy(() =>
  import("./FileChip.tsx").then((m) => ({ default: m.FileIconSprite })),
);

const Preferences = lazy(() =>
  import("./Preferences.tsx").then((m) => ({ default: m.Preferences })),
);

type DialogState =
  | "palette"
  | "projects"
  | "new"
  | "settings"
  | "voice"
  | "providers"
  | "existing"
  | "locate"
  | "usage"
  | "performance"
  | { pauseProject: ProjectId }
  | { deleteProject: ProjectId }
  | { projectSettings: ProjectId };
const removedProjects = Atom.family((key: string) =>
  workspaceValue(key + ":removed", Schema.Array(Schema.String)),
);
const lastParents = Atom.family((key: string) => workspaceValue(key + ":parent", Schema.String));
type Creation =
  | { status: "preparing"; name: string }
  | { status: "failed"; input: NewProject; message: string }
  | { status: "ready"; project: Project };

function LoadError({ retry }: { readonly retry: () => void }) {
  const t = useMessages().workspace;
  return (
    <main className="grid h-full place-content-center gap-3 text-center text-sm text-muted">
      <p role="alert">{t.projectsError}</p>
      <button className="secondary" onClick={retry}>
        {t.tryAgain}
      </button>
    </main>
  );
}

export function App() {
  const license = useAtomValue(licenseAtom);
  const retry = useAtomRefresh(licenseAtom);
  if (AsyncResult.isInitial(license)) return null;
  if (!AsyncResult.isSuccess(license)) return <LoadError retry={retry} />;
  const { state } = license.value;
  return state === "licensed" || state === "notRequired" ? (
    <Hub />
  ) : (
    <LicenseGate status={license.value} />
  );
}

function Hub() {
  const engine = useAtomValue(engineAtom);
  const projects = useAtomValue(projectsAtom);
  const models = useAtomValue(agentModelsAtom);
  const refresh = useAtomRefresh(projectsAtom);
  const resend = useAtomRefresh(agentModelsAtom);
  if (
    AsyncResult.isSuccess(projects) &&
    AsyncResult.isSuccess(engine) &&
    AsyncResult.isSuccess(models)
  ) {
    return (
      <ProjectShell
        distro={engine.value.distro}
        engineError={engine.value.engineError}
        projects={projects.value}
        refresh={refresh}
      />
    );
  }
  if (
    AsyncResult.isInitial(projects) ||
    AsyncResult.isInitial(engine) ||
    AsyncResult.isInitial(models)
  )
    return null;
  return (
    <LoadError
      retry={() => {
        refresh();
        resend();
      }}
    />
  );
}

const agentBadges = [
  {
    status: "done",
    Icon: Check,
    className: "rounded-full bg-success/10 px-1 text-success inset-ring inset-ring-success/40",
  },
  {
    status: "failed",
    Icon: CircleAlert,
    className: "text-danger",
  },
  { status: "working", Icon: Bot, className: "opacity-80" },
  {
    status: "waiting",
    Icon: CirclePause,
    className: "text-warning",
  },
] as const;

function MarkSeen({ id }: { readonly id: ThreadId }) {
  const mark = useAtomSet(markThreadSeenAtom(id));
  useEffect(() => mark(), [mark]);
  return null;
}

/** An archived thread is out of the list, so how its turn ended waits for no one. */
function ArchivedEnds({ id }: { readonly id: ProjectId }) {
  const options = useAtomValue(threadPreferences(id)) ?? {};
  const states = useAtomValue(threadActivityAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.threads : {},
  );
  return Object.keys(options).map((key) => {
    const threadId = ThreadId.make(key);
    const status = options[key]?.archived && states[threadId]?.status;
    return status === "done" || status === "failed" ? <MarkSeen key={key} id={threadId} /> : null;
  });
}

function ProjectActivity({ id }: { readonly id: ProjectId }) {
  const messages = useMessages();
  const t = messages.workspace;

  const counts = useAtomValue(threadActivityAtom, (state) =>
    AsyncResult.isSuccess(state) ? state.value.projects[id] : undefined,
  );
  if (!counts) return null;
  const badges = agentBadges.flatMap((badge) => {
    const count = counts[badge.status];
    if (!count) return [];
    const description = t.activity[badge.status](count);
    return [{ ...badge, count, description }];
  });
  if (!badges.length) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5 leading-5 tabular-nums">
      {badges.map(({ status, description, count, Icon, className }) => {
        return (
          <span
            key={status}
            role="img"
            aria-label={description}
            title={description}
            className={`flex h-4.5 items-center gap-0.5 ${className}`}
          >
            <Icon aria-hidden size={14} />
            {count.toLocaleString(messages.tag)}
          </span>
        );
      })}
    </span>
  );
}

function ProjectShell({
  distro,
  engineError,
  projects,
  refresh,
}: {
  readonly distro: string | null;
  readonly engineError: string | null;
  readonly projects: readonly Project[];
  readonly refresh: () => void;
}) {
  const messages = useMessages();
  const t = messages.workspace;

  const update = useAtomValue(updateAtom);
  const storageKey = distro ? "project-tabs:wsl:" + distro : "project-tabs";
  const [removed = [], setRemoved] = useAtom(removedProjects(storageKey));
  const [parent, setParent] = useAtom(lastParents(storageKey));
  const recent = projects.filter((game) => !removed.includes(game.id));
  const [toast, setToast] = useState<{ text: string; restore?: ProjectId }>();
  const [notice, setNotice] = useState(engineError);
  const [tabs, setTabs] = useState(() => restoreTabs(recent, localStorage.getItem(storageKey)));
  const [dialog, setDialog] = useState<DialogState>();
  const [creation, setCreation] = useState<Creation>();
  const create = useAtomSet(createProjectAtom, { mode: "promiseExit" });
  const cancelCreate = useAtomSet(createProjectAtom);
  const setupStep = useAtomValue(setupStepAtom);
  const attach = useAtomSet(openFolderAtom, { mode: "promiseExit" });
  const erase = useAtomSet(deleteProjectAtom, { mode: "promiseExit" });
  const [deletion, setDeletion] = useState<{ busy: boolean; error: string }>();
  const [chosenFolder, setChosenFolder] = useState("");
  const [attachError, setAttachError] = useState("");
  const [attaching, setAttaching] = useState(false);
  const showFolder = (locate = false, path = "") => {
    setChosenFolder(path);
    if (creation?.status === "failed" && dialog === "new") setCreation(undefined);
    setAttachError("");
    setDialog(locate ? "locate" : "existing");
  };
  const newProject = creation?.status === "preparing" ? undefined : () => setDialog("new");
  const autoOpen = useRef(false);
  const paletteButton = useRef<HTMLButtonElement>(null);
  const selectedTab = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const initialTabs = useRef(tabs);
  const byId = new Map(projects.map((game) => [game.id, game]));
  const current = tabs.active ? byId.get(tabs.active) : undefined;
  const [view, setView] = useAtom(projectView(current?.id));
  const hasCurrent = Boolean(current);
  const dismiss = () => {
    if (dialog === "new" && creation?.status === "failed") setCreation(undefined);
    setDialog(undefined);
  };
  const open = (id: ProjectId) => {
    dismiss();
    if (creation?.status === "ready" && creation.project.id === id) setCreation(undefined);
    setTabs((previous) => openTab(previous, id));
  };
  const close = (id: ProjectId) => setTabs((previous) => closeTab(previous, id));

  useLayoutEffect(() => {
    if (tabs.active || (dialog && dialog !== "new")) autoOpen.current = false;
  }, [tabs.active, dialog]);

  const dictation = useAtomValue(dictationControlAtom);
  useLayoutEffect(() => bindPushToTalk(dictation), [dictation]);
  const registry = useContext(RegistryContext);
  useLayoutEffect(
    () =>
      registry.subscribe(voiceSettingsAtom, (requested) => {
        if (!requested) return;
        registry.set(voiceSettingsAtom, false);
        setDialog("voice");
      }),
    [registry],
  );

  useLayoutEffect(() => {
    window.addEventListener("focus", clearBadge);
    return () => window.removeEventListener("focus", clearBadge);
  }, []);

  useLayoutEffect(
    () =>
      registry.subscribe(threadAlertsAtom, (result) => {
        if (!AsyncResult.isSuccess(result)) return;
        const alert = result.value;
        const settings = registry.get(notificationSettings) ?? defaultNotifications;
        if (settings.chime) chime(alert.kind);
        if (settings.desktop)
          notify(alert, () => {
            const { projectId, threadId } = alert;
            window.focus();
            setDialog(undefined);
            setTabs((previous) => openTab(previous, projectId));
            registry.set(projectView(projectId), "agents");
            openThread(registry, projectId, threadId);
          });
      }),
    [registry],
  );

  const reasonFor = (cause: Cause.Cause<unknown>) => {
    const reason = Cause.squash(cause);
    if (reason instanceof ProjectError && reason.field)
      return {
        name: t.invalidGame,
        folder: t.badParent,
        readonly: t.noWrite,
        copy: t.copyError,
        existing: t.taken,
        repository: t.trustedGame,
        different: t.differentGame,
      }[reason.field];
    return reason instanceof Error ? reason.message : t.createError;
  };
  const register = async (folder: string) => {
    if (attaching) return;
    setAttaching(true);
    setAttachError("");
    const result = await attach({
      folder,
      ...(dialog === "locate" && current ? { replace: current.id } : {}),
    });
    setAttaching(false);
    if (Exit.isFailure(result)) {
      setAttachError(reasonFor(result.cause));
      return;
    }
    const id = result.value.id;
    setRemoved(removed.filter((item) => item !== id));
    registry.refresh(projectAvailableAtom(id));
    refresh();
    open(id);
  };
  const submit = async (input: NewProject) => {
    if (creation?.status === "preparing") return;
    autoOpen.current = !tabs.active;
    setCreation({ status: "preparing", name: input.name });
    const result = await create(input);
    if (Exit.isFailure(result)) {
      if (Cause.hasInterruptsOnly(result.cause)) {
        setCreation(undefined);
        refresh();
        return;
      }
      setCreation({
        status: "failed",
        input,
        message: reasonFor(result.cause),
      });
      return;
    }
    setParent(input.parentFolder);
    setDialog((previous) => (previous === "new" ? undefined : previous));
    if (autoOpen.current) {
      setCreation(undefined);
      open(result.value.id);
    } else {
      setCreation({ status: "ready", project: result.value });
    }
    refresh();
  };

  useLayoutEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(tabs));
    const target = hasCurrent ? selectedTab.current : paletteButton.current;
    if (!target || (tabs.active && !hasCurrent)) return undefined;
    const reveal = () => target.scrollIntoView({ block: "nearest", inline: "nearest" });
    const resize = new ResizeObserver(reveal);
    if (strip.current) resize.observe(strip.current);
    // Let Base UI register a newly added tab before moving keyboard focus to it.
    const frame = requestAnimationFrame(() => {
      if (initialTabs.current !== tabs && !panel.current?.contains(document.activeElement))
        target.focus({ preventScroll: true });
      reveal();
    });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [tabs, hasCurrent, storageKey]);

  const togglePause = ({ id, paused }: Project) => {
    if (!paused) {
      setDialog({ pauseProject: id });
      return;
    }
    dismiss();
    // Mounted for good, so the resume goes on after the tab or the menu closes.
    registry.mount(pauseProjectAtom(id));
    registry.set(pauseProjectAtom(id), false);
  };
  const pausing =
    typeof dialog === "object" && "pauseProject" in dialog
      ? byId.get(dialog.pauseProject)
      : undefined;
  const deleting =
    typeof dialog === "object" && "deleteProject" in dialog
      ? byId.get(dialog.deleteProject)
      : undefined;
  const askDelete = (id: ProjectId) => {
    if (deletion?.busy) return;
    setDeletion(undefined);
    setDialog({ deleteProject: id });
  };
  const deleteProject = async ({ id, name }: Project) => {
    if (deletion?.busy) return;
    setDeletion({ busy: true, error: "" });
    // The closed tab reads and stores nothing more for the project.
    const wasOpen = tabs.open.includes(id);
    close(id);
    const result = await erase(id);
    if (Exit.isFailure(result)) {
      const reason = Cause.squash(result.cause);
      setDeletion({
        busy: false,
        error: reason instanceof Error ? reason.message : messages.projects.deletion.failed,
      });
      if (wasOpen) setTabs((previous) => openTab(previous, id));
      return;
    }
    setDeletion(undefined);
    setRemoved(removed.filter((item) => item !== id));
    if (creation?.status === "ready" && creation.project.id === id) setCreation(undefined);
    setDialog(undefined);
    setToast({ text: messages.projects.deletion.done(name) });
  };
  const folderActions = (project: Project) => [
    {
      label: project.paused ? messages.performance.resume : messages.performance.pause,
      run: () => togglePause(project),
    },
    { label: t.settings, run: () => setDialog({ projectSettings: project.id }) },
    {
      label: t.copyFolder,
      run: async () => {
        dismiss();
        try {
          await navigator.clipboard.writeText(project.folder);
          setToast({ text: t.copiedPath });
        } catch {
          setNotice(t.copyFailed + " · " + project.folder);
        }
      },
    },
    ...(!distro
      ? [
          {
            label: t.reveal,
            run: async () => {
              dismiss();
              if (!(await window.rofoundry.revealFolder(project.folder).catch(() => false)))
                setNotice(t.missingFolder + " · " + project.folder);
            },
          },
        ]
      : []),
    {
      label: t.forget,
      run: () => {
        dismiss();
        close(project.id);
        setRemoved([...removed, project.id]);
        setToast({ text: t.forgot, restore: project.id });
      },
    },
    {
      label: messages.projects.deletion.open,
      danger: true,
      run: () => askDelete(project.id),
    },
  ];
  const cycle = (step: number) => {
    if (!tabs.active) return;
    const index = tabs.open.indexOf(tabs.active) + step;
    const next = tabs.open.at(index % tabs.open.length);
    if (next) open(next);
  };
  useCommands(
    {
      "commandPalette.toggle": () => (dialog === "palette" ? dismiss() : setDialog("palette")),
      "settings.open": () => setDialog("settings"),
      "usage.open": () => setDialog("usage"),
      "performance.open": () => setDialog("performance"),
      "projects.switch": () => setDialog("projects"),
      "project.new": () => newProject?.(),
      "project.settings": () => {
        if (current) setDialog({ projectSettings: current.id });
      },
      "tab.close": () => {
        if (tabs.active) close(tabs.active);
      },
      "tab.next": () => cycle(1),
      "tab.previous": () => cycle(-1),
      "view.agents": () => {
        if (current) setView("agents");
      },
      "view.assets": () => {
        if (current) setView("assets");
      },
      "view.game": () => {
        if (current) setView("game");
      },
    },
    {
      // Lazy dialogs can be pending before their DOM role is mounted.
      ...(dialog && { dialogOpen: true }),
      paletteOpen: dialog === "palette",
      projectOpen: Boolean(tabs.active),
    },
  );

  const labels = useShortcutLabels();
  const palette = labels("commandPalette.toggle");
  const createProject = labels("project.new");
  const closeTabLabel = labels("tab.close");
  const usage = labels("usage.open");
  const performance = labels("performance.open");
  const settings = labels("settings.open");

  return (
    <Tabs.Root
      value={tabs.active}
      onValueChange={open}
      className="app-shell flex h-full flex-col text-sm"
    >
      <Suspense fallback={null}>
        <FileIconSprite />
      </Suspense>
      <header className="titlebar">
        <div className="brand">
          <Anvil dev={import.meta.env.DEV} size={20} />
          <span>Rofoundry</span>
        </div>
        {tabs.open.length > 0 && (
          <Tabs.List
            ref={strip}
            activateOnFocus={false}
            aria-label={t.openProjects}
            className="tabs flex min-w-0 gap-1 overflow-x-auto"
            onWheel={(event) => {
              if (!event.deltaX && !event.shiftKey && !event.ctrlKey) {
                event.currentTarget.scrollLeft += event.deltaY;
              }
            }}
          >
            {tabs.open.map((id) => {
              const project = byId.get(id);
              if (!project) return null;
              const active = id === tabs.active;

              return (
                <ContextMenu.Root key={id}>
                  <ContextMenu.Trigger
                    role="presentation"
                    className={`group relative flex shrink-0 items-center ${active ? "min-w-32" : ""}`}
                    onMouseDown={(event) => {
                      if (event.button === 2) event.preventDefault();
                    }}
                    onAuxClick={(event) => {
                      if (event.button === 1) close(id);
                    }}
                  >
                    <Tabs.Tab
                      ref={active ? selectedTab : null}
                      value={id}
                      className="project-tab"
                      title={project.folder}
                      aria-keyshortcuts={
                        closeTabLabel.aria ? "Delete " + closeTabLabel.aria : "Delete"
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Delete") close(id);
                      }}
                    >
                      <ProjectMark project={project} active={active} />
                      <span className="max-w-30 truncate">{project.name}</span>
                      {project.paused && (
                        <Pause
                          size={14}
                          className="shrink-0"
                          aria-label={messages.performance.projectPaused}
                        />
                      )}
                      <ProjectActivity id={id} />
                      <ArchivedEnds id={id} />
                    </Tabs.Tab>
                    {active && (
                      <button
                        tabIndex={-1}
                        aria-label={t.closeName(project.name)}
                        title={closeTabLabel.title(t.closeProject)}
                        className="icon absolute right-1.5 size-6"
                        onClick={() => close(id)}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </ContextMenu.Trigger>
                  <FolderMenu actions={folderActions(project)} />
                </ContextMenu.Root>
              );
            })}
          </Tabs.List>
        )}
        <button
          className="toolbar"
          aria-label={t.newProject}
          aria-haspopup="dialog"
          aria-keyshortcuts={createProject.aria}
          title={createProject.title(t.newProject)}
          disabled={!newProject}
          onClick={newProject}
        >
          <Plus size={17} /> {!current && <span>{t.newProject}</span>}
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1 pl-3">
          <button
            ref={paletteButton}
            className="toolbar gap-1"
            aria-label={t.palette}
            aria-keyshortcuts={palette.aria}
            aria-haspopup="dialog"
            title={palette.title(t.palette)}
            onClick={() => setDialog("palette")}
          >
            <Search size={15} />
            {palette.kbd && <kbd>{palette.kbd}</kbd>}
          </button>
          {update.status === "ready" && (
            <button
              className="toolbar text-ember"
              disabled={creation?.status === "preparing"}
              title={t.install(update.version)}
              onClick={() => window.rofoundry.restartUpdate()}
            >
              <RefreshCw size={15} /> {t.restart}
            </button>
          )}
          <button
            className="icon"
            aria-label={messages.performance.title}
            title={performance.title(messages.performance.title)}
            aria-keyshortcuts={performance.aria}
            aria-haspopup="dialog"
            onClick={() => setDialog("performance")}
          >
            <Gauge size={17} />
          </button>
          <button
            className="icon"
            aria-label={t.usage}
            title={usage.title(t.usage)}
            aria-keyshortcuts={usage.aria}
            aria-haspopup="dialog"
            onClick={() => setDialog("usage")}
          >
            <ChartNoAxesColumn size={17} />
          </button>
          <button
            className="icon"
            data-settings=""
            aria-label={t.settings}
            title={settings.title(t.settings)}
            aria-keyshortcuts={settings.aria}
            aria-haspopup="dialog"
            onClick={() => setDialog("settings")}
          >
            <Settings size={16} />
          </button>
        </div>
      </header>
      {toast && (
        <Toast
          value={toast}
          text={toast.text}
          clear={setToast}
          undo={
            toast.restore
              ? () => {
                  setRemoved(removed.filter((id) => id !== toast.restore));
                  if (toast.restore) open(toast.restore);
                }
              : undefined
          }
        />
      )}
      {notice && (
        <div role="alert" className="flex items-center justify-between gap-3 px-4 py-2 text-danger">
          <span className="min-w-0 wrap-anywhere">{notice}</span>
          <button className="secondary" onClick={() => setNotice(null)}>
            {t.dismiss}
          </button>
        </div>
      )}
      {creation && dialog !== "new" && (
        <div
          role={creation.status === "failed" ? "alert" : "status"}
          className="flex min-h-10 shrink-0 items-center gap-2 border-b border-line bg-panel px-4 py-1 text-[13px]"
        >
          {creation.status === "preparing" ? (
            <>
              <LoaderCircle size={15} className="shrink-0 text-ember motion-safe:animate-spin" />
              <span className="truncate">
                {t.preparing(creation.name)} {t.steps[setupStep]}
              </span>
              <button
                className="secondary"
                disabled={setupStep === "committing"}
                onClick={() => cancelCreate(Atom.Interrupt)}
              >
                {t.cancel}
              </button>
            </>
          ) : (
            <>
              {creation.status === "ready" ? (
                <>
                  <CircleCheck size={15} className="shrink-0 text-ember" />
                  <span className="truncate">{t.ready(creation.project.name)}</span>
                  <button className="toolbar text-ember" onClick={() => open(creation.project.id)}>
                    {t.open}
                  </button>
                </>
              ) : (
                <>
                  <CircleAlert size={15} className="shrink-0 text-danger" />
                  <span className="max-h-20 overflow-y-auto wrap-anywhere">
                    {t.creationFailed(creation.input.name)} {creation.message}
                  </span>
                  <button className="toolbar text-ember" onClick={newProject}>
                    {t.edit}
                  </button>
                </>
              )}
              <button
                className="icon ml-auto"
                aria-label={t.dismiss}
                onClick={() => setCreation(undefined)}
              >
                <X size={15} />
              </button>
            </>
          )}
        </div>
      )}
      <main inert={!!dialog} ref={panel} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {current ? (
          <Tabs.Panel
            value={current.id}
            // Base UI makes panels focusable, which rings the whole workspace.
            tabIndex={undefined}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <ProjectGate
              key={current.id + current.folder}
              project={current}
              locate={() => showFolder(true)}
            >
              <WorkspaceSlot
                settings={() => setDialog("settings")}
                key={current.id}
                project={current}
                providers={() => setDialog("providers")}
                covered={!!dialog}
              />
            </ProjectGate>
          </Tabs.Panel>
        ) : !tabs.active ? (
          <Home
            existing={() => showFolder()}
            projects={recent}
            open={open}
            create={newProject}
            browse={() => setDialog("projects")}
          />
        ) : (
          <p className="m-auto text-muted" role="status">
            {t.openingProject}
          </p>
        )}
      </main>
      {dialog === "palette" && (
        <CommandPalette
          dismiss={dismiss}
          navigate={setDialog}
          projects={recent}
          open={open}
          active={
            current
              ? {
                  project: current,
                  view,
                  switchView: (next) => {
                    setView(next);
                    dismiss();
                  },
                  settings: () => setDialog({ projectSettings: current.id }),
                  pause: () => togglePause(current),
                }
              : undefined
          }
          create={newProject}
        />
      )}
      {dialog === "performance" && <PerformanceDialog projects={projects} dismiss={dismiss} />}
      {pausing && <PauseDialog project={pausing} dismiss={dismiss} />}
      {deleting && (
        <DeleteDialog
          key={deleting.id}
          project={deleting}
          busy={!!deletion?.busy}
          error={deletion?.error ?? ""}
          remove={() => void deleteProject(deleting)}
          dismiss={dismiss}
        />
      )}
      <Suspense fallback={null}>
        {dialog &&
          dialog !== "palette" &&
          dialog !== "performance" &&
          !(typeof dialog === "object" && !("projectSettings" in dialog)) &&
          (dialog === "usage" ||
          dialog === "settings" ||
          dialog === "voice" ||
          dialog === "providers" ||
          typeof dialog === "object" ? (
            <Preferences
              creating={creation?.status === "preparing"}
              projects={recent}
              active={typeof dialog === "object" ? dialog.projectSettings : current?.id}
              initial={typeof dialog === "object" ? "projectSettings" : dialog}
              dismiss={dismiss}
              deleteProject={askDelete}
            />
          ) : (
            <Dialogs
              dialog={dialog}
              dismiss={dismiss}
              projects={recent}
              tabs={tabs}
              open={open}
              initial={creation?.status === "failed" ? creation.input : undefined}
              parent={parent}
              pending={dialog === "new" && creation?.status === "preparing"}
              cancel={() => cancelCreate(Atom.Interrupt)}
              failure={creation?.status === "failed" ? creation.message : ""}
              actions={folderActions}
              chosenFolder={chosenFolder}
              existing={(path) => showFolder(false, path)}
              register={register}
              attaching={attaching}
              attachError={attachError}
              submit={submit}
              create={newProject}
            />
          ))}
      </Suspense>
    </Tabs.Root>
  );
}

function ProjectGate({
  project,
  locate,
  children,
}: {
  project: Project;
  locate: () => void;
  children: React.ReactNode;
}) {
  const t = useMessages().workspace;
  const source = projectAvailableAtom(project.id);
  const status = useAtomValue(source);
  const retry = useAtomRefresh(source);
  useLayoutEffect(() => {
    retry();
    window.addEventListener("focus", retry);
    return () => window.removeEventListener("focus", retry);
  }, [retry]);
  if (AsyncResult.isInitial(status))
    return (
      <p role="status" className="m-auto">
        {t.openingProject}
      </p>
    );
  if (AsyncResult.isSuccess(status) && status.value) return children;
  if (AsyncResult.isFailure(status))
    return (
      <section className="m-auto space-y-3 p-6 text-center">
        <p role="alert">{t.projectsError}</p>
        <button className="secondary" onClick={retry}>
          {t.retry}
        </button>
      </section>
    );
  return (
    <section className="m-auto max-w-xl space-y-3 p-6 text-center">
      <h2 className="text-xl" role="alert">
        {t.missingFolder}
      </h2>
      <p className="font-mono text-xs wrap-anywhere">{project.folder}</p>
      <p>{t.restoreFolder}</p>
      <div className="flex justify-center gap-2">
        <button className="secondary" onClick={retry}>
          {t.retry}
        </button>
        <button className="primary" onClick={locate}>
          {t.locate}
        </button>
      </div>
    </section>
  );
}
function WorkspaceSlot(props: React.ComponentProps<typeof import("./Workspace.tsx").Workspace>) {
  const t = useMessages().workspace;

  const result = useAtomValue(workspaceModuleAtom);
  if (AsyncResult.isSuccess(result)) return <result.value.Workspace {...props} />;
  return AsyncResult.isFailure(result) ? (
    <p className="p-5 text-muted" role="alert">
      {t.loadError}
    </p>
  ) : (
    <p className="p-5 text-muted" role="status">
      {t.opening}
    </p>
  );
}

function Home({
  existing,
  projects,
  open,
  create,
  browse,
}: {
  readonly projects: readonly Project[];
  readonly open: (id: ProjectId) => void;
  readonly create: (() => void) | undefined;
  existing: () => void;
  readonly browse: () => void;
}) {
  const t = useMessages().workspace;

  const labels = useShortcutLabels();
  const browseKey = labels("projects.switch").kbd;
  const createKey = labels("project.new").kbd;
  return (
    <section className="flex flex-1 flex-col items-center overflow-y-auto px-6 py-8 text-center">
      <div className="my-auto flex w-full max-w-lg flex-col items-center pb-10 [@media(max-height:640px)]:pb-0">
        <StarterBrick />
        <h1 className="mb-2 text-[28px] leading-tight font-semibold tracking-tight">
          {projects.length ? t.openProject : t.firstGame}
        </h1>
        {projects.length ? (
          <div className="mt-4 mb-5 w-full">
            {projects
              .slice(-3)
              .toReversed()
              .map((project) => (
                <button
                  key={project.id}
                  className="row gap-3 text-left"
                  title={project.folder}
                  onClick={() => open(project.id)}
                >
                  <ProjectMark project={project} />
                  <span className="max-w-1/2 truncate font-medium text-ink">{project.name}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">
                    {project.folder}
                  </span>
                </button>
              ))}
          </div>
        ) : (
          <p className="mb-6 text-[15px] text-muted">{t.start}</p>
        )}
        <div className="flex gap-2">
          <button className="secondary" onClick={existing}>
            {t.existingGame}
          </button>
          {projects.length > 0 && (
            <button className="secondary" onClick={browse}>
              {t.allProjects} {browseKey && <kbd>{browseKey}</kbd>}
            </button>
          )}
          <button className="primary" disabled={!create} onClick={create}>
            <Plus size={16} />
            {t.newProject} {createKey && <kbd>{createKey}</kbd>}
          </button>
        </div>
      </div>
    </section>
  );
}
