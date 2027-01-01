import { Anvil } from "./Anvil.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { threadPreferences, displayThreads, settledFolded } from "./threadPreferences.ts";
import { SidebarControls, ThreadSidebar, useDraftLabel } from "./ThreadHistory.tsx";
import { workspaceSaveFailed } from "./workspaceStorage.ts";
import { ProjectAssets } from "./assets/ProjectAssets.tsx";
import { MyGame } from "./assets/MyGame.tsx";
import {
  RegistryContext,
  useAtom,
  useAtomRefresh,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import type {
  FollowUp,
  Project,
  ProjectId,
  TurnInput,
  Conversation,
  Thread,
  ThreadId,
  Provider,
  TurnOptions,
} from "@rofoundry/contracts";
import * as Atom from "effect/reactivity/Atom";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  type ComponentProps,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  changesAtom,
  reviewAtom,
  studioAtom,
  conversationAtom,
  startThreadAtom,
  interruptAtom,
  pauseThreadAtom,
  resumeThreadAtom,
  markThreadSeenAtom,
  respondAtom,
  threadActivityAtom,
  sendMessageAtom,
  pauseProjectAtom,
  threadsAtom,
} from "./atoms.ts";
import {
  starterDismissed,
  draftHasContent,
  initialSelection,
  threadSelection,
  isDraft,
  type DraftId,
  projectView,
  draftMessage,
  draftSetup,
  turnSettings,
  type DraftKey,
} from "./drafts.ts";
import { useOpenThread } from "./openThread.ts";
import { tokenSpeed, usageLabel } from "./threadUsage.ts";
import { useAppearance } from "./appearance.ts";
import { Button, buttonVariants, IconButton } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { ComposerActions, ComposerCard, ComposerFrame, ComposerTray } from "./ui/composer.tsx";
import { Hint, Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { availableTextModel, threadModel } from "./modelPreferences.ts";
import { useModelCatalog } from "./useModelCatalog.ts";
import { projectModel, ThreadError } from "@rofoundry/contracts";
import {
  ArrowUp,
  Maximize,
  Wrench,
  GitBranch,
  MicOff,
  Pause,
  FileDiff,
  RefreshCw,
  Square,
  CircleAlert,
  TriangleAlert,
  X,
} from "./icons.tsx";
import { Modal } from "./Dialogs.tsx";
import { Diff } from "./Diff.tsx";
import { PromptEditor } from "./PromptEditor.tsx";
import {
  AttachFiles,
  ComposerFiles,
  ComposerImages,
  useImageProblemFace,
  useFileIntake,
} from "./ComposerImages.tsx";
import { watchComposerRows } from "./composerRows.ts";
import { draftFiles, unsentFiles } from "./draftFiles.ts";
import {
  draftImages,
  imageUploads,
  preparingImages,
  sendAfterImages,
  unsentImages,
} from "./draftImages.ts";
import { dictationAtom, dictationControlAtom, voiceSettingsAtom } from "./speech/dictation.ts";
import { usePreferences, useProviderNames, ids } from "./providers.ts";
import { DictationButton, useVoiceFace } from "./VoiceIndicator.tsx";
import { type PillFace, PillSpinner, StatusPill } from "./StatusPill.tsx";
import { describe, usePermissionFace, useSubagentFace, useWorkFace } from "./threadFaces.tsx";
import { StartingThread, Timeline } from "./Timeline.tsx";
import { QueuedMessages } from "./QueuedMessages.tsx";
import { followUpFor, submitWay, unsentText } from "./followUp.ts";
import { useCommands } from "./keybindings/dispatcher.ts";
import { ThreadTools, ToolButton } from "./ThreadTools.tsx";
import { useProjectPaused } from "./ProjectPause.tsx";

import {
  branchLabel,
  listedAs,
  promptTarget,
  shownRows,
  stepOrder,
  subagentsOf,
  threadSections,
  turnEnd,
} from "./threadRows.ts";

function ThreadView(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="thread-view"
      className="@container-size/thread-view m-(--gap) flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border border-edge bg-panel text-panel-ink inset-shadow-2xs inset-shadow-white/8"
      {...props}
    />
  );
}

/** A thread or a new one: its head, what was said and the composer. `--gutter` is its side margin. */
function ThreadChat(props: ComponentProps<"section">) {
  return (
    <section
      data-slot="thread-chat"
      className="relative @container flex min-h-0 min-w-0 flex-1 flex-col [--gutter:round(0.875rem,1px)] chat-compact:[--gutter:round(0.5rem,1px)]"
      {...props}
    />
  );
}

function ThreadHead(props: ComponentProps<"div">) {
  return (
    <div
      data-slot="thread-head"
      className="flex min-h-[46px] flex-none items-center gap-1.5 border-b border-line bg-raised/55 px-2 py-1.25 @max-[540px]:gap-0.75 @max-[540px]:px-1.5"
      {...props}
    />
  );
}

function ThreadTitle(props: ComponentProps<"h2">) {
  return <h2 className="min-w-0 flex-1 truncate text-sm font-bold tracking-tight" {...props} />;
}

/** The end of a thread, with the composer. It lies over the end of a conversation. */
function ThreadDock({ over = false, ...props }: ComponentProps<"div"> & { over?: boolean }) {
  return (
    <div
      className={cn(
        "mx-auto grid w-[calc(100%-2*var(--gutter))] max-w-(--chat-width) flex-none grid-cols-1 gap-2.5 pt-1.5 pb-(--gutter) wrap-anywhere chat-compact:gap-1.25",
        over ? "absolute inset-x-0 bottom-0" : "relative",
      )}
      {...props}
    />
  );
}

export function Workspace({
  settings,
  project,
  providers,
  covered,
}: {
  settings: () => void;
  providers: () => void;
  readonly project: Project;
  /** Whether a dialog hides the thread. */
  readonly covered: boolean;
}) {
  const t = useMessages().workspace;

  const projectPaused = useProjectPaused(project);
  const registry = useContext(RegistryContext);
  const options = useAtomValue(threadPreferences(project.id)) ?? {};
  const list = threadsAtom(project.id);
  const threads = useAtomValue(list);
  const refresh = useAtomRefresh(list);
  const [selection, setSelection] = useAtom(threadSelection(project.id));
  const openThread = useOpenThread(project.id);
  const saveFailed = useAtomValue(workspaceSaveFailed);
  const [view, setView] = useAtom(projectView(project.id));
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!selection && AsyncResult.isSuccess(threads))
      setSelection(initialSelection(project.id, threads.value));
  }, [selection, threads, project.id, setSelection]);

  function open(id: DraftKey) {
    setView("agents");
    openThread(id);
    focusComposer(document.activeElement);
  }
  /** A thread that is still loading takes no text yet. Moving the focus meanwhile ends the wait. */
  function focusComposer(from: Element | null, frames = 120) {
    window.requestAnimationFrame(() => {
      const field = panel.current?.querySelector<HTMLElement>(
        '[data-slot="thread-composer"] .cm-content[contenteditable="true"]',
      );
      const moved = document.activeElement !== from && document.activeElement !== document.body;
      if (field) field.focus();
      else if (!moved && frames) focusComposer(from, frames - 1);
    });
  }
  /** An empty new thread on screen is already the one to write in. */
  function create() {
    const active = selection?.active;
    open(
      active && isDraft(active) && !draftHasContent(registry, active)
        ? active
        : `draft:${project.id}:${crypto.randomUUID()}`,
    );
  }

  const available = displayThreads(AsyncResult.isSuccess(threads) ? threads.value : [], options);
  const listed = available.filter(({ parentThreadId }) => !parentThreadId);
  const active = selection?.active;
  const current = active && listedAs(active, available);
  const inbox = listed.filter(({ id }) => !options[id]?.archived);
  const sectionsNow = () => {
    const activity = registry.get(threadActivityAtom);
    return threadSections(
      inbox,
      available,
      AsyncResult.isSuccess(activity) ? activity.value.threads : {},
      (id) => !!options[id]?.pinned,
    );
  };
  /** The threads that needed the user when they opened the first of them. */
  const queue = useRef<readonly ThreadId[]>([]);
  const enter = useEffectEvent((id: DraftKey | undefined) => {
    if (queue.current.some((queued) => queued === id)) return;
    const rows = sectionsNow().find((section) => section.id === "needsYou")?.rows ?? [];
    const waiting = rows.map((row) => row.thread.id);
    queue.current = waiting.some((queued) => queued === id) ? waiting : [];
  });
  useLayoutEffect(() => enter(current), [current]);
  /** Opens the row above or below the one on screen, in the order the list shows them. */
  function step(by: 1 | -1) {
    if (view !== "agents" || !selection || !current) return false;
    const folded = !!registry.get(settledFolded(project.id));
    const rows = stepOrder(
      selection.drafts,
      sectionsNow().flatMap((section) =>
        shownRows(section, folded, current).map(({ thread: { id } }) => id),
      ),
      queue.current.filter((queued) => inbox.some(({ id }) => id === queued)),
      current,
    );
    const next = rows[rows.indexOf(current) + by];
    if (next) open(next);
    return true;
  }
  useCommands({
    "thread.new": create,
    "thread.next": () => step(1),
    "thread.previous": () => step(-1),
  });
  const thread = available.find(({ id }) => id === active);
  /** Writes in the composer of a thread, or in a new thread if that one is settled. */
  const ask = (text: string, asked?: Thread, elsewhere?: string) => {
    const activity = registry.get(threadActivityAtom);
    const states = AsyncResult.isSuccess(activity) ? activity.value.threads : {};
    const writing =
      active && isDraft(active) && !registry.get(startThreadAtom(active)).waiting
        ? active
        : undefined;
    const target = promptTarget(asked, writing, available, states);
    const id: DraftKey = target ?? `draft:${project.id}:${crypto.randomUUID()}`;
    const prompt = elsewhere && id !== asked?.id ? elsewhere + "\n\n" + text : text;
    registry.update(draftMessage(id), (draft) => (draft ? draft + "\n\n" + prompt : prompt));
    open(id);
  };
  const dashboardId: DraftId = `draft:${project.id}:home`;
  const rail = (
    <ProjectAssets
      project={project}
      threads={available}
      activeThread={selection && thread?.id}
      view={view}
      onView={setView}
      settings={settings}
      ask={ask}
      onThread={open}
    />
  );
  if (view === "assets") return rail;
  if (view === "game")
    return (
      <>
        {rail}
        <MyGame
          project={project}
          onCreate={() => open(dashboardId)}
          onSelect={({ id }) => open(id)}
          onView={setView}
          composer={
            selection && (
              <NewThread
                project={project}
                paused={projectPaused}
                id={dashboardId}
                intro={false}
                providers={providers}
                onOpen={() => open(dashboardId)}
              />
            )
          }
        />
      </>
    );
  if (!selection || !active || !AsyncResult.isSuccess(threads))
    return (
      <>
        {rail}
        <ThreadView>
          {AsyncResult.isFailure(threads) ? (
            <div className="flex items-start gap-3 p-5">
              <p role="alert">{describe(t, threads.cause)}</p>
              <Button onClick={refresh}>{t.retry}</Button>
            </div>
          ) : (
            <p className="p-5 text-muted">{t.loading}</p>
          )}
        </ThreadView>
      </>
    );

  const sidebar = {
    project,
    threads: listed,
    drafts: selection.drafts,
    current: current ?? active,
    active,
    onOpen: open,
    create,
  };
  const controls = <SidebarControls {...sidebar} />;
  return (
    <>
      {rail}
      <ThreadSidebar {...sidebar} />
      {saveFailed && (
        <p role="alert" className="px-4 py-2 text-warning">
          {t.saveError}
        </p>
      )}
      <ThreadView ref={panel}>
        {isDraft(active) ? (
          <NewThread
            key={active}
            project={project}
            paused={projectPaused}
            id={active}
            providers={providers}
            controls={controls}
            intro={!available.length}
          />
        ) : thread ? (
          <Chat
            key={active}
            thread={thread}
            covered={covered}
            projectPaused={projectPaused}
            providers={providers}
            controls={controls}
            subagents={subagentsOf(active, available)}
            parent={available.find(({ id }) => id === thread.parentThreadId)}
            onOpen={open}
          />
        ) : (
          <ThreadChat>
            <ThreadHead>{controls}</ThreadHead>
            <p role="status" className="p-5 text-muted">
              {t.openingThread}
            </p>
          </ThreadChat>
        )}
      </ThreadView>
    </>
  );
}

function NewThread({
  intro,
  project,
  paused,
  id,
  providers,
  controls,
  onOpen,
}: {
  readonly project: Project;
  readonly paused: boolean;
  intro: boolean;
  readonly id: DraftId;
  readonly providers: () => void;
  readonly controls?: ReactNode;
  /** Set on the dashboard, where the thread opens in the workspace. */
  readonly onOpen?: () => void;
}) {
  const messages = useMessages();
  const t = messages.workspace;

  const [setup = { provider: "claude" }, setSetup] = useAtom(draftSetup(id));
  const [request, start] = useAtom(startThreadAtom(id));
  const prefs = usePreferences();
  const fallback = ids.find((candidate) => prefs[candidate].enabled);
  const choice = projectModel(project);
  const preferred = choice && !setup.settings ? choice.provider : setup.provider;
  const provider = prefs[preferred].enabled ? preferred : (fallback ?? preferred);
  const busy = request.waiting;
  const setDraft = useAtomSet(draftMessage(id));
  const [guide, setGuide] = useState(false);
  const [dismissed, dismissIntro] = useAtom(starterDismissed(project.id));
  const starting = busy && !onOpen;
  const label = useDraftLabel(id);
  const failure = AsyncResult.isFailure(request) && !request.waiting ? request.cause : undefined;
  const pausedFace = useProjectPausedFace(project.id, paused);
  const composer = (
    <Composer
      providersSettings={providers}
      projectId={project.id}
      // The message shows as sent, and its draft keeps it until the server has it.
      draftKey={starting ? `${id}:sending` : id}
      provider={provider}
      defaults={provider === choice?.provider ? choice : undefined}
      settings={provider === setup.provider ? (setup.settings ?? {}) : {}}
      configure={(settings) => setSetup({ provider, settings })}
      onProviderChange={(next, settings) => setSetup({ provider: next, settings })}
      pending={busy}
      paused={paused}
      faces={[
        starting
          ? {
              kind: "working",
              key: "working",
              icon: <PillSpinner />,
              title: messages.threads.preparingWorkspace,
            }
          : undefined,
        failure && {
          kind: "problem",
          key: "start",
          icon: <CircleAlert size={15} />,
          title: t.startFailed,
          detail: <p>{describe(t, failure)}</p>,
          dismiss: () => start(Atom.Reset),
        },
        pausedFace,
      ]}
      onSend={(message) => {
        onOpen?.();
        start({
          ...message,
          projectId: project.id,
          provider,
          textModel: availableTextModel(prefs),
        });
      }}
    />
  );
  if (starting)
    return (
      <ThreadChat aria-label={t.newThread}>
        <ThreadHead>
          {controls}
          <ThreadTitle>{label}</ThreadTitle>
        </ThreadHead>
        <StartingThread id={id} projectId={project.id} />
        <ThreadDock over>{composer}</ThreadDock>
      </ThreadChat>
    );
  return (
    <ThreadChat aria-label={t.newThread}>
      <ThreadHead>
        {controls}
        <ThreadTitle>{t.newThread}</ThreadTitle>
        {onOpen && (
          <IconButton title={t.focus} aria-label={t.focus} onClick={onOpen}>
            <Maximize size={16} />
          </IconButton>
        )}
      </ThreadHead>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="my-auto px-3 py-2 text-center">
          {onOpen && (
            <div className="mb-3.5 grid place-items-center drop-shadow-lift *:text-ember">
              <Anvil dev={false} size={56} />
            </div>
          )}
          <h1
            className={cn(
              "flex flex-wrap items-baseline justify-center gap-x-1.5 text-center text-2xl tracking-tight chat-compact:p-4 chat-compact:text-lg/normal",
              onOpen && "font-bold",
            )}
          >
            <span>{t.build}</span>
            <span className="flex min-w-0 max-w-full">
              <span className="truncate font-semibold" title={project.name}>
                {project.name}
              </span>
              {t.question}
            </span>
          </h1>
          {intro && !dismissed && (
            <div className="mx-auto mt-3 max-w-xl space-y-3 text-sm text-muted">
              <div className="flex items-center justify-center gap-1">
                <p>{t.starterNote}</p>
                <IconButton
                  title={t.dismiss}
                  aria-label={t.dismiss}
                  onClick={() => dismissIntro(true)}
                >
                  <X size={14} />
                </IconButton>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {[t.explainStarter, t.changeStarter].map((text) => (
                  <Button
                    key={text}
                    onClick={(event) => {
                      setDraft((current) => (current ? current + "\n" + text : text));
                      event.currentTarget
                        .closest("section")
                        ?.querySelector<HTMLElement>('[role="textbox"]')
                        ?.focus();
                    }}
                  >
                    {text}
                  </Button>
                ))}
              </div>
              <div className="flex justify-center gap-3">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={guide}
                  onClick={() => setGuide(!guide)}
                >
                  {t.studioGuide}
                </Button>
              </div>
              {guide && <p>{t.studioHint}</p>}
            </div>
          )}
        </div>
        <ThreadDock>{composer}</ThreadDock>
      </div>
    </ThreadChat>
  );
}

/** Why nothing goes out while the project is paused, with the way back. */
function useProjectPausedFace(project: ProjectId, paused: boolean): PillFace | undefined {
  const t = useMessages().performance;
  const [{ waiting }, setPaused] = useAtom(pauseProjectAtom(project));
  return paused
    ? {
        kind: "problem",
        key: "project-paused",
        icon: <Pause size={15} />,
        title: t.projectPaused,
        ...(!waiting && { action: { label: t.resume, run: () => setPaused(false) } }),
      }
    : undefined;
}

function ThreadUsage({ threadId }: { threadId: ThreadId }) {
  const messages = useMessages();
  const t = messages.workspace;

  const stats = useAppearance().stats;
  const usage = useAtomValue(conversationAtom(threadId), (result) =>
    AsyncResult.isSuccess(result) ? result.value.usage : undefined,
  );
  if (!stats || !usage?.tokenTurns) return null;
  const speed = tokenSpeed(usage, messages);

  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        className="shrink-0 tabular-nums hover:text-ink @max-[540px]:max-w-[45%] @max-[540px]:truncate"
        aria-label={t.threadUsage}
      >
        {usageLabel(usage, messages)}
      </TooltipTrigger>
      <TooltipContent>
        <div className="font-medium">{t.threadUsage}</div>
        <div className="text-muted">{t.tokens(usage.tokenTurns)}</div>
        <dl className="my-1 grid grid-cols-2 gap-x-5 tabular-nums">
          <dt>{t.input}</dt>
          <dd className="text-right">{usage.input.toLocaleString(messages.tag)}</dd>
          <dt>{t.read}</dt>
          <dd className="text-right">{usage.cached.toLocaleString(messages.tag)}</dd>
          <dt>{t.written}</dt>
          <dd className="text-right">{usage.written.toLocaleString(messages.tag)}</dd>
          <dt>{t.output}</dt>
          <dd className="text-right">{usage.output.toLocaleString(messages.tag)}</dd>
          {speed && (
            <>
              <dt>{t.speed}</dt>
              <dd className="text-right">{speed}</dd>
            </>
          )}
        </dl>
      </TooltipContent>
    </Tooltip>
  );
}

function Changes({ thread, dismiss }: { thread: Thread; dismiss: () => void }) {
  const t = useMessages().workspace;

  const changes = useAtomValue(changesAtom(thread.id));
  const refresh = useAtomRefresh(changesAtom(thread.id));
  return (
    <Modal open wide dismiss={dismiss} title={t.changes} icon={<FileDiff size={17} />}>
      <div className="flex items-center justify-between gap-2 px-5 py-3 text-xs text-muted">
        <span className="truncate">
          {/^0+$/.test(thread.baseCommit)
            ? thread.title
            : t.since(thread.title, thread.baseCommit.slice(0, 8))}
        </span>
        <IconButton aria-label={t.refresh} onClick={refresh}>
          <RefreshCw size={14} />
        </IconButton>
      </div>
      <div className="max-h-[55vh] overflow-auto border-t border-line bg-canvas p-4 font-mono text-xs leading-5">
        {AsyncResult.isSuccess(changes) ? (
          changes.value ? (
            <Diff text={changes.value} />
          ) : (
            t.unchanged
          )
        ) : AsyncResult.isFailure(changes) ? (
          <p role="alert">{describe(t, changes.cause)}</p>
        ) : (
          t.reading
        )}
      </div>
    </Modal>
  );
}

function useDictationFailureFace(draftKey: DraftKey): PillFace | undefined {
  const t = useMessages().workspace;
  const dictation = useAtomValue(dictationControlAtom);
  const failure = useAtomValue(dictationAtom, (view) =>
    view.failure?.target === draftKey ? view.failure : null,
  );
  const openVoiceSettings = useAtomSet(voiceSettingsAtom);
  return failure
    ? {
        kind: "problem",
        key: "dictation:" + failure.message,
        icon: <MicOff size={15} />,
        title: failure.message,
        ...((failure.reason === "model" || failure.reason === "cleanup") && {
          action: { label: t.voice, run: () => openVoiceSettings(true) },
        }),
        dismiss: () => dictation.dismiss(),
      }
    : undefined;
}

function Composer({
  providersSettings,
  projectId,
  draftKey,
  provider,
  defaults,
  settings,
  configure,
  pending,
  posting = false,
  paused = false,
  suggestion,
  delegated = false,
  asking,
  faces,
  branch,
  onProviderChange,
  onSend,
  onStop,
}: {
  providersSettings: () => void;
  onProviderChange?: ((provider: Provider, settings: TurnOptions) => void) | undefined;
  projectId: ProjectId;
  draftKey: DraftKey;
  provider: Provider;
  defaults: TurnOptions | undefined;
  settings: TurnOptions;
  configure: (options: TurnOptions) => void;
  pending: boolean;
  /** A message is on its way. Another one waits for it, and the editor stays open and focused. */
  posting?: boolean;
  paused?: boolean;
  suggestion?: Conversation["suggestion"];
  delegated?: boolean;
  /** The permission the agent waits for. A message refuses it and says what to do instead. */
  asking?: string | undefined;
  /** What the pill above the composer can say, besides what the composer itself reports. */
  faces: readonly (PillFace | undefined)[];
  /** Where the agent works. A new thread has no branch yet. */
  branch?: ReactNode;
  /** `refuses` is the permission that waited when the user sent the message. */
  onSend: (input: TurnInput, followUp: FollowUp, refuses?: string) => void;
  onStop?: (() => void) | undefined;
}) {
  const t = useMessages().workspace;

  const prefs = usePreferences();
  const names = useProviderNames();
  const pref = prefs[provider];
  const name = names[provider];
  const running = !!onStop;
  const mode = settings.mode ?? "ask";
  const hasDraft = useAtomValue(draftMessage(draftKey), (value) => !!value?.trim());
  const registry = useContext(RegistryContext);
  const dictation = useAtomValue(dictationControlAtom);
  const catalogs = {
    claude: useModelCatalog("claude", provider === "claude" || !!onProviderChange),
    codex: useModelCatalog("codex", provider === "codex" || !!onProviderChange),
  };
  const options = catalogs[provider].models;
  const { model, effort } = threadModel(options, pref, defaults, settings);
  const selected = options.find((m) => m.id === model);
  const unavailable = !!settings.model && !selected;
  const fast = !!selected?.fast && !!settings.fast;

  const providers = onProviderChange ? ids.filter((id) => prefs[id].enabled) : [provider];
  const composer = useRef<HTMLDivElement>(null);
  const intake = useFileIntake(draftKey);
  const ready = pref.enabled && !unavailable && !pending && !posting && !paused;
  const idle = ready && !running;
  const suggest = prefs.suggestNextPrompt && !delegated;
  const canSend = ready && hasDraft;
  // Set for one submit by the shortcut that sends a message the other way during a turn.
  const otherWay = useRef(false);
  const usual = asking ? "steer" : followUpFor(prefs.followUp, false);
  const ownFaces = [
    useVoiceFace(draftKey),
    useDictationFailureFace(draftKey),
    useImageProblemFace(draftKey),
  ];
  const missingModel: PillFace | undefined =
    pref.enabled && unavailable
      ? {
          // It blocks the next message, which matters once the turn ended.
          kind: running ? "notice" : "problem",
          key: "model",
          icon: <TriangleAlert size={15} />,
          title: t.missingModel,
        }
      : undefined;
  useCommands({
    "composer.sendAlternate": (event) => {
      const form = composer.current?.closest("form");
      if (!form || !(event.target instanceof Node) || !form.contains(event.target)) return false;
      otherWay.current = true;
      form.requestSubmit();
      return true;
    },
  });
  const submit = (refuses: string | undefined) => {
    const { other, later } = submitWay(otherWay, () => latest.current(refuses));
    if (dictation.submit(draftKey, later)) return;
    if (sendAfterImages(registry, draftKey, later)) return;
    const prompt = registry.get(draftMessage(draftKey));
    const images = imageUploads(registry.get(draftImages(draftKey)));
    const files = registry.get(draftFiles(draftKey)) ?? [];
    if (ready && prompt?.trim())
      onSend(
        {
          prompt,
          ...(images.length && { images }),
          ...(files.length && { files }),
          ...(suggest && { suggestNextPrompt: true }),
          mode,
          fast,
          ...(effort && { effort }),
          ...(model ? { model } : {}),
        },
        refuses ? "steer" : followUpFor(prefs.followUp, other),
        refuses,
      );
  };
  // A send that waits for a dictation or an image still goes out once the user left this thread.
  const latest = useRef(submit);
  useLayoutEffect(() => {
    latest.current = submit;
  });
  return (
    <form
      aria-busy={pending || posting}
      onSubmit={(event) => {
        event.preventDefault();
        submit(asking);
      }}
    >
      <StatusPill faces={[...ownFaces, ...faces, missingModel]} />
      <ComposerFrame ref={composer} {...intake}>
        <ComposerCard ref={watchComposerRows}>
          <div className="col-start-2 row-start-1 min-w-0 group-data-tall/card:col-span-full">
            <PromptEditor
              suggestion={idle && suggest ? suggestion : undefined}
              hint={asking ? t.redirect : undefined}
              projectId={projectId}
              draftKey={draftKey}
              name={name}
              pending={pending}
            />
          </div>
          <div className="col-start-2 row-start-2 hidden gap-1.5 px-1.5 group-data-tall/card:grid">
            <ComposerImages draftKey={draftKey} />
            <ComposerFiles draftKey={draftKey} />
          </div>
          <AttachFiles draftKey={draftKey} disabled={pending} />
          <ComposerActions>
            <DictationButton draftKey={draftKey} disabled={pending} />
            {onStop && (
              <IconButton
                type="button"
                tone="stop"
                size="composer"
                title={t.stop}
                aria-label={t.stop}
                onClick={onStop}
              >
                <Square size={12} filled />
              </IconButton>
            )}
            {(!onStop || hasDraft) && (
              <IconButton
                type="submit"
                tone="send"
                size="composer"
                aria-label={onStop ? (usual === "queue" ? t.queue : t.sendNow) : t.send}
                aria-keyshortcuts="Enter"
                title={
                  paused
                    ? t.resume
                    : onStop
                      ? usual === "queue"
                        ? t.queue
                        : t.sendNow
                      : t.sendHint
                }
                disabled={!canSend}
              >
                <ArrowUp size={16} />
              </IconButton>
            )}
          </ComposerActions>
        </ComposerCard>
        <ComposerTray>
          {/* It takes the room the settings leave, so the branch is the first to shorten. */}
          <div className="flex min-w-0 flex-1">{branch}</div>
          {pref.enabled ? (
            <ModelPicker
              anchor={composer}
              label={onProviderChange ? t.provider : t.model(name)}
              disabled={running || pending}
              providers={providers}
              catalogs={catalogs}
              selected={selected}
              provider={provider}
              settings={{ mode, model, fast, ...(effort && { effort }) }}
              configure={(id, next) => {
                if (id === provider) configure(next);
                else onProviderChange?.(id, next);
              }}
            />
          ) : (
            <Button type="button" variant="link" size="xs" onClick={providersSettings}>
              {onProviderChange ? t.selectProvider : t.enable(name)}
            </Button>
          )}
        </ComposerTray>
      </ComposerFrame>
    </form>
  );
}

/** What a thread's requests are doing. It outlives the view, so leaving a thread loses no error. */
const requestState = Atom.family((_id: ThreadId) =>
  Atom.make({
    /** A stop, a refusal by message or a resume that must finish before the next one. */
    sending: false,
    /**
     * A message or an answer on its way to the agent, which can take a moment to accept a message
     * into its turn. The editor and Stop stay usable meanwhile.
     */
    posting: false,
    /** A change to the queue. The composer stays usable meanwhile, so it can take the focus after. */
    arranging: false,
    error: "",
    toolError: "",
    /** The failed turn whose notice the user closed. */
    dismissed: "",
  }).pipe(Atom.keepAlive),
);

/** Tells the hub that the user saw how the thread's turn ended, once it shows and has the focus. */
function useSeen({ id }: Thread, covered: boolean) {
  const mark = useAtomSet(markThreadSeenAtom(id));
  const ended = useAtomValue(threadActivityAtom, (result) => {
    const status = AsyncResult.isSuccess(result) ? result.value.threads[id]?.status : undefined;
    return status === "done" || status === "failed";
  });
  useEffect(() => {
    if (!ended || covered) return undefined;
    const see = () => {
      if (document.hasFocus()) mark();
    };
    see();
    window.addEventListener("focus", see);
    return () => window.removeEventListener("focus", see);
  }, [ended, covered, mark]);
}

function Chat({
  thread,
  covered,
  projectPaused,
  providers,
  controls,
  parent,
  subagents,
  onOpen,
}: {
  readonly thread: Thread;
  readonly covered: boolean;
  readonly projectPaused: boolean;
  readonly providers: () => void;
  readonly controls: ReactNode;
  readonly parent: Thread | undefined;
  readonly subagents: readonly Thread[];
  readonly onOpen: (id: ThreadId) => void;
}) {
  const messages = useMessages();
  const t = messages.workspace;

  const threadId = thread.id;
  const showBranch = useAppearance().branch;
  const registry = useContext(RegistryContext);
  useSeen(thread, covered);
  const [configured, configure] = useAtom(turnSettings(thread.id));
  const settings: TurnOptions = configured ?? thread.initialOptions ?? {};
  const mode = settings.mode ?? "ask";
  const [showChanges, setShowChanges] = useState(false);
  const [{ sending, posting, arranging, error, toolError, dismissed }, setRequest] = useAtom(
    requestState(threadId),
  );
  const setError = (text: string) => setRequest((request) => ({ ...request, error: text }));
  const setToolError = (text: string) => setRequest((request) => ({ ...request, toolError: text }));
  const review = useAtomValue(reviewAtom(threadId));
  const retry = useAtomRefresh(reviewAtom(threadId));
  const reviewFailure = AsyncResult.isFailure(review) ? Cause.squash(review.cause) : undefined;
  const checkoutFailed =
    reviewFailure instanceof ThreadError && reviewFailure.operation === "checkout";
  const [toolsOpen, setToolsOpen] = useState(false);
  const source = conversationAtom(threadId);
  const state = useAtomValue(source, (result) =>
    AsyncResult.isSuccess(result) ? undefined : result,
  );
  const running = useAtomValue(
    source,
    (result) => AsyncResult.isSuccess(result) && result.value.running,
  );
  const suggestion = useAtomValue(source, (result) =>
    AsyncResult.isSuccess(result) ? result.value.suggestion : undefined,
  );
  const permission = useAtomValue(source, (result) =>
    AsyncResult.isSuccess(result) ? result.value.permission : null,
  );

  const send = useAtomSet(sendMessageAtom(threadId), { mode: "promiseExit" });
  const respond = useAtomSet(respondAtom(threadId), { mode: "promiseExit" });
  const stop = useAtomSet(interruptAtom(threadId), { mode: "promiseExit" });
  const [pauseRequest, pause] = useAtom(pauseThreadAtom(threadId));
  const pauseFailed = AsyncResult.isFailure(pauseRequest) && !pauseRequest.waiting;
  const resume = useAtomSet(resumeThreadAtom(threadId), { mode: "promiseExit" });
  const frozen = useAtomValue(
    studioAtom,
    (result) =>
      AsyncResult.isSuccess(result) &&
      result.value.sessions.some(
        (session) => session.threadId === threadId && session.phase === "unresponsive",
      ),
  );
  const draft = draftMessage(threadId);
  const setDraft = useAtomSet(draft);
  const setImages = useAtomSet(draftImages(threadId));
  const setFiles = useAtomSet(draftFiles(threadId));
  const pending = sending || pauseRequest.waiting;
  const pinned = useRef(true);
  const track =
    (busy: "sending" | "posting" | "arranging") =>
    async (action: Promise<Exit.Exit<void, unknown>>) => {
      setRequest((request) => ({ ...request, [busy]: true, error: "" }));
      const result = await action;
      setRequest((request) => ({
        ...request,
        [busy]: false,
        ...(Exit.isFailure(result) && { error: describe(t, result.cause) }),
      }));
      return Exit.isSuccess(result);
    };
  const handle = track("sending");
  const post = track("posting");
  const resumeThread = async () => {
    if (await handle(resume(undefined))) pause(Atom.Reset);
  };
  const problem = <CircleAlert size={15} />;
  const conversationFailed = useAtomValue(source, (result) => {
    const log = AsyncResult.isSuccess(result) ? result.value.messages : [];
    const last = turnEnd(log.slice(log.findLastIndex(({ kind }) => kind === "user") + 1));
    return last?.kind === "error" ? last : undefined;
  });
  const failedPrompt = useAtomValue(source, (result) => {
    const last = AsyncResult.isSuccess(result)
      ? result.value.messages.findLast(({ kind }) => kind === "user")
      : undefined;
    return last && !last.senderThreadId && !last.images?.length && !last.files?.length
      ? last.text
      : undefined;
  });
  const hasText = useAtomValue(draft, (text) => !!text);
  const images = useAtomValue(draftImages(threadId)).length;
  const preparing = useAtomValue(preparingImages(threadId));
  const files = useAtomValue(draftFiles(threadId))?.length;
  const hasDraft = hasText || !!images || !!preparing || !!files;
  const composer = useRef<HTMLDivElement>(null);
  /** Sends the failed turn's message again, with what the composer is set to now. */
  const again = (prompt: string) => {
    setDraft(prompt);
    composer.current?.querySelector("form")?.requestSubmit();
  };
  const faces: readonly (PillFace | undefined)[] = [
    usePermissionFace(thread.paused ? null : permission, pending || posting, error, (allow) => {
      if (permission) void post(respond({ requestId: permission.id, allow }));
    }),
    useSubagentFace(subagents, onOpen),
    useWorkFace(thread, subagents, { open: onOpen, changes: () => setShowChanges(true) }),
    error
      ? {
          kind: "problem",
          key: "request:" + error,
          icon: problem,
          title: t.requestFailed,
          detail: <p>{error}</p>,
          dismiss: () => setError(""),
        }
      : undefined,
    toolError
      ? {
          kind: "problem",
          key: "tool:" + toolError,
          icon: problem,
          title: t.requestFailed,
          detail: <p>{toolError}</p>,
          dismiss: () => setToolError(""),
        }
      : undefined,
    AsyncResult.isFailure(pauseRequest) && !pauseRequest.waiting
      ? {
          kind: "problem",
          key: "cleanup",
          icon: problem,
          title: t.pauseError,
          detail: <p>{describe(t, pauseRequest.cause)}</p>,
        }
      : undefined,
    useProjectPausedFace(thread.projectId, projectPaused),
    thread.paused
      ? {
          kind: "problem",
          key: "paused",
          icon: <Pause size={15} />,
          title: t.threadPaused,
          ...(!pending && {
            action: { label: messages.performance.resume, run: () => void resumeThread() },
          }),
        }
      : undefined,
    AsyncResult.isFailure(review)
      ? {
          kind: checkoutFailed ? "problem" : "notice",
          key: "review",
          icon: problem,
          title: checkoutFailed ? t.checkoutFailed : t.reviewFailed,
          detail: (
            <>
              <p>{checkoutFailed ? t.checkThread : t.reviewError}</p>
              <p className="text-muted">{describe(t, review.cause)}</p>
            </>
          ),
          action: { label: t.retry, run: retry },
        }
      : undefined,
    conversationFailed && !running && conversationFailed.id !== dismissed
      ? {
          kind: "failed",
          key: conversationFailed.id,
          icon: problem,
          title: t.turnFailed,
          detail: <p>{conversationFailed.text}</p>,
          ...(failedPrompt !== undefined &&
            !hasDraft && { action: { label: t.retry, run: () => again(failedPrompt) } }),
          dismiss: () =>
            setRequest((request) => ({ ...request, dismissed: conversationFailed.id })),
        }
      : undefined,
    frozen
      ? {
          kind: "failed",
          key: "frozen",
          icon: <TriangleAlert size={15} />,
          title: messages.threads.unresponsive,
          detail: <p>{t.frozen}</p>,
        }
      : undefined,
  ];
  return (
    <ThreadChat aria-label={t.conversation}>
      <ThreadHead>
        {controls}
        <div className="min-w-0 flex-1">
          <ThreadTitle title={thread.title}>{thread.title}</ThreadTitle>
          <div className="flex items-center gap-3 text-xs text-muted empty:hidden @max-[540px]:gap-1 @max-[540px]:text-2xs">
            {parent && (
              <Button
                type="button"
                variant="link-muted"
                size="inline"
                className="max-w-64 @max-[540px]:max-w-[45%]"
                title={t.openParent(parent.title)}
                onClick={() => onOpen(parent.id)}
              >
                <span className="truncate">{t.subagent(parent.title)}</span>
              </Button>
            )}
            <ThreadUsage threadId={threadId} />
          </div>
        </div>
        <div
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setToolsOpen(false);
          }}
          onKeyDown={(event) => {
            if (toolsOpen && event.key === "Escape") {
              event.stopPropagation();
              setToolsOpen(false);
            }
          }}
        >
          <Hint label={t.tools}>
            <Button
              variant="ghost"
              size="xs"
              className="hidden h-7 @max-[820px]:inline-flex"
              aria-label={t.tools}
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen(!toolsOpen)}
            >
              <Wrench size={15} /> <span>{t.toolsShort}</span>
            </Button>
          </Hint>
          <div
            className={cn(
              "flex items-center gap-1.5",
              toolsOpen
                ? "@max-[820px]:absolute @max-[820px]:top-[46px] @max-[820px]:right-1.5 @max-[820px]:z-2 @max-[820px]:max-h-[min(230px,calc(100%-50px))] @max-[820px]:max-w-[calc(100%-12px)] @max-[820px]:flex-wrap @max-[820px]:overflow-auto @max-[820px]:rounded-lg @max-[820px]:border @max-[820px]:border-edge @max-[820px]:bg-panel @max-[820px]:p-1.5 @max-[820px]:shadow-lg"
                : "@max-[820px]:hidden",
            )}
            onClick={() => setToolsOpen(false)}
          >
            <Hint label={t.changes}>
              <ToolButton
                variant="ghost"
                aria-label={t.changes}
                onClick={() => setShowChanges(true)}
              >
                <FileDiff size={16} />
              </ToolButton>
            </Hint>
            <ThreadTools
              thread={thread}
              running={state ? undefined : running}
              pending={pending}
              projectPaused={projectPaused}
              cleanupFailed={pauseFailed}
              onPause={() => {
                setError("");
                pause(undefined);
              }}
              onResume={resumeThread}
              onError={setToolError}
            />
          </div>
        </div>
        {showChanges && <Changes thread={thread} dismiss={() => setShowChanges(false)} />}
      </ThreadHead>
      {state && AsyncResult.isFailure(state) ? (
        <p role="alert" className="flex-1 p-5">
          {describe(t, state.cause)}
        </p>
      ) : state ? (
        <p className="flex-1 p-5 text-muted" role="status">
          {t.openingThread}
        </p>
      ) : (
        <Timeline
          threadId={threadId}
          projectId={thread.projectId}
          working={running && !permission && !thread.paused}
          pinnedRef={pinned}
          mode={mode}
        />
      )}
      <ThreadDock over={!state} ref={composer}>
        {!state && (
          <QueuedMessages
            threadId={threadId}
            disabled={pending || arranging || !!thread.paused}
            handle={track("arranging")}
            restore={(prompt) =>
              setDraft((current) => (current ? current + "\n\n" + prompt : prompt))
            }
          />
        )}
        <Composer
          providersSettings={providers}
          projectId={thread.projectId}
          draftKey={threadId}
          provider={thread.provider}
          defaults={thread.defaultModel ? { model: thread.defaultModel } : undefined}
          settings={settings}
          configure={configure}
          pending={pending || !!state || checkoutFailed}
          posting={posting}
          paused={!!thread.paused}
          delegated={!!thread.parentThreadId}
          asking={thread.paused ? undefined : permission?.id}
          faces={faces}
          branch={
            showBranch && (
              <div
                className={cn(buttonVariants({ variant: "tray", size: "tray" }), "min-w-0 shrink")}
                title={thread.branch + "\n" + thread.folder}
              >
                <GitBranch size={16} />
                <span className="truncate">{branchLabel(thread)}</span>
              </div>
            )
          }
          suggestion={suggestion}
          onStop={running && !thread.paused ? () => void handle(stop(undefined)) : undefined}
          onSend={async (message, followUp, refuses) => {
            pinned.current = true;
            if (refuses && !(await handle(respond({ requestId: refuses, allow: false })))) {
              const now = registry.get(source);
              if (!AsyncResult.isSuccess(now) || now.value.permission?.id === refuses) return;
              // The request ended on its own meanwhile, so nothing is left to refuse.
              setError("");
            }
            if (await post(send({ ...message, followUp }))) {
              setDraft((current) => unsentText(current, message.prompt));
              setImages((current) => unsentImages(current, message.images));
              setFiles((current) => unsentFiles(current, message.files));
            }
          }}
        />
      </ThreadDock>
    </ThreadChat>
  );
}
