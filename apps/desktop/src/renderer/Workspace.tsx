import { useMessages, type Messages } from "./i18n/runtime.ts";
import { Popover } from "@base-ui/react/popover";
import { Mosaic } from "./Mosaic.tsx";
import { panelIds } from "./mosaic.ts";
import { ThreadHistory } from "./ThreadHistory.tsx";
import { workspaceSaveFailed } from "./workspaceStorage.ts";
import { ProjectAssets } from "./assets/ProjectAssets.tsx";
import { ProjectMap } from "./assets/ProjectMap.tsx";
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
import { type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";

import {
  changesAtom,
  studioAtom,
  conversationAtom,
  startThreadAtom,
  interruptAtom,
  pauseThreadAtom,
  resumeThreadAtom,
  respondAtom,
  sendMessageAtom,
  threadActivityAtom,
  threadsAtom,
} from "./atoms.ts";
import {
  initialPanels,
  projectPanels,
  openPanel,
  hidePanel,
  isDraft,
  type DraftId,
  projectView,
  draftMessage,
  draftSetup,
  keepHiddenDraft,
  turnSettings,
  type DraftKey,
} from "./drafts.ts";
import { tokenSpeed, usageLabel } from "./threadUsage.ts";
import { useAppearance } from "./appearance.ts";
import { Hint, Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { availableTextModel, threadModel } from "./modelPreferences.ts";
import { useModelCatalog } from "./useModelCatalog.ts";
import { projectModel } from "@rofoundry/contracts";
import {
  ArrowUp,
  Columns2,
  Rows2,
  GripVertical,
  Maximize,
  Minimize,
  Ellipsis,
  Wrench,
  CirclePause,
  CircleAlert,
  CircleCheck,
  GitBranch,
  LoaderCircle,
  MicOff,
  Pause,
  FileDiff,
  RefreshCw,
  ShieldQuestionMark,
  Square,
  SquarePen,
  TriangleAlert,
  X,
} from "lucide-react";
import { Modal } from "./Dialogs.tsx";
import { Diff } from "./Diff.tsx";
import { PromptEditor } from "./PromptEditor.tsx";
import {
  AttachFiles,
  ComposerFiles,
  ComposerImages,
  ImageAlert,
  useFileIntake,
} from "./ComposerImages.tsx";
import { draftFiles, unsentFiles } from "./draftFiles.ts";
import { draftImages, imageUploads, sendAfterImages, unsentImages } from "./draftImages.ts";
import { dictationAtom, dictationControlAtom, voiceSettingsAtom } from "./speech/dictation.ts";
import { usePreferences, useProviderNames, ids } from "./providers.ts";
import { DictationButton, VoiceIsland } from "./VoiceIndicator.tsx";
import { Timeline } from "./Timeline.tsx";
import { QueuedMessages } from "./QueuedMessages.tsx";
import { followUpFor, submitWay, unsentText } from "./followUp.ts";
import { useCommands } from "./keybindings/dispatcher.ts";
import { ThreadTools } from "./ThreadTools.tsx";

import { branchLabel } from "./threadRows.ts";
import "./workspace.css";

function describe(t: Messages["workspace"], cause: Cause.Cause<unknown>) {
  const reason = Cause.squash(cause);
  return reason instanceof Error ? reason.message : t.serverError;
}

export function Workspace({
  project,
  onProjects,
}: {
  readonly project: Project;
  readonly onProjects: () => void;
}) {
  const t = useMessages().workspace;

  const list = threadsAtom(project.id);
  const threads = useAtomValue(list);
  const refresh = useAtomRefresh(list);
  const [panels, setPanels] = useAtom(projectPanels(project.id));
  const saveFailed = useAtomValue(workspaceSaveFailed);
  const [view, setView] = useAtom(projectView(project.id));
  const workspace = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!panels && AsyncResult.isSuccess(threads))
      setPanels(initialPanels(project.id, threads.value));
  }, [panels, threads, project.id, setPanels]);

  function open(id: DraftKey, axis?: "x" | "y") {
    setView("agents");
    setPanels((state) => state && openPanel(state, id, axis));
    window.requestAnimationFrame(() => {
      const field = workspace.current?.querySelector<HTMLElement>(
        '.mosaic-panel[data-active="true"] .thread-composer [role="textbox"]',
      );
      field?.focus();
    });
  }
  function createThread(axis?: "x" | "y") {
    open(`draft:${project.id}:${crypto.randomUUID()}`, axis);
  }

  const available = AsyncResult.isSuccess(threads) ? threads.value : [];
  const find = (id: string) => available.find((thread) => thread.id === id);
  const select = (thread: Thread) => open(thread.id);
  const toolbar = (
    <ProjectAssets
      project={project}
      threads={available}
      activeThread={panels && find(panels.active)?.id}
      view={view}
      onView={setView}
      onCreateThread={() => createThread()}
      onThread={(id) => open(id)}
      agentTools={
        panels && (
          <ThreadHistory
            project={project}
            threads={available}
            current={find(panels.active)}
            onSelect={select}
            onProjects={onProjects}
            drafts={panels.hiddenDrafts.map((id) => (
              <HiddenDraft key={id} id={id} onOpen={() => open(id)} />
            ))}
          />
        )
      }
    />
  );
  if (view === "assets") return toolbar;
  if (view === "game" || view === "map")
    return (
      <>
        {toolbar}
        {view === "map" ? <ProjectMap project={project} /> : <MyGame project={project} />}
      </>
    );
  if (AsyncResult.isFailure(threads))
    return (
      <>
        {toolbar}
        <div className="flex items-center gap-3 p-5">
          <p className="text-danger" role="alert">
            {describe(t, threads.cause)}
          </p>
          <button className="secondary" onClick={refresh}>
            {t.retry}
          </button>
        </div>
      </>
    );
  if (!panels || !AsyncResult.isSuccess(threads))
    return (
      <>
        {toolbar}
        <p className="p-5 text-muted">{t.loading}</p>
      </>
    );

  const openIds = panelIds(panels.layout);
  function focus(id: string) {
    setPanels((state) => state && { ...state, active: id, focused: !state.focused });
  }
  return (
    <>
      {toolbar}
      {saveFailed && (
        <p role="alert" className="px-4 py-2 text-warning">
          {t.saveError}
        </p>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" ref={workspace}>
        {panels.focused && (
          <nav className="focus-tabs" aria-label={t.openThreads}>
            {openIds.map((id) => (
              <button
                key={id}
                aria-current={id === panels.active}
                onClick={() => setPanels((state) => state && { ...state, active: id })}
              >
                <PanelActivity thread={find(id)} />
                <span className="truncate">{find(id)?.title ?? t.newThread}</span>
              </button>
            ))}
          </nav>
        )}
        <Mosaic
          layout={panels.layout}
          active={panels.active}
          focused={panels.focused}
          onLayout={(layout) => setPanels((state) => state && { ...state, layout })}
          onActivate={(id) =>
            setPanels((state) => (state && state.active !== id ? { ...state, active: id } : state))
          }
          onFocus={focus}
          renderPanel={(id) => {
            const controls: PanelControls = {
              focused: panels.focused,
              onFocus: () => focus(id),
              onSplit: createThread,
              onHide:
                openIds.length > 1
                  ? (keep) => setPanels((state) => state && hidePanel(state, id, keep))
                  : undefined,
            };
            if (isDraft(id)) return <NewThread project={project} id={id} controls={controls} />;
            const thread = find(id);
            if (!thread)
              return (
                <p role="status" className="p-5 text-muted">
                  {t.openingThread}
                </p>
              );
            return (
              <Chat
                thread={thread}
                controls={controls}
                parent={available.find((candidate) => candidate.id === thread.parentThreadId)}
                onSelect={select}
              />
            );
          }}
        />
      </div>
    </>
  );
}

function HiddenDraft({ id, onOpen }: { id: DraftId; onOpen: () => void }) {
  const t = useMessages().workspace;

  const text = useAtomValue(draftMessage(id));
  const images = useAtomValue(draftImages(id)).length;
  const files = useAtomValue(draftFiles(id))?.length ?? 0;
  return (
    <button onClick={onOpen}>
      <SquarePen size={14} />
      <span className="truncate">
        {t.draft(text || (images ? t.imageCount(images) : files ? t.fileCount(files) : ""))}
      </span>
    </button>
  );
}

type PanelControls = {
  focused: boolean;
  onFocus: () => void;
  onSplit: (axis: "x" | "y") => void;
  onHide: ((keep: boolean) => void) | undefined;
};

type MenuAnchor = "trigger" | { x: number; y: number };

function PanelHead({
  children,
  controls,
  draft,
  busy,
}: {
  children: ReactNode;
  controls: PanelControls;
  draft?: DraftId;
  busy: boolean;
}) {
  const t = useMessages().workspace;

  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const point = anchor && anchor !== "trigger" ? anchor : null;
  const label = controls.focused ? t.restore : t.focus;
  const registry = useContext(RegistryContext);
  const dictation = useAtomValue(dictationControlAtom);
  return (
    <div
      className="thread-head"
      onContextMenu={(event) => {
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
        event.preventDefault();
        setAnchor({ x: event.clientX, y: event.clientY });
      }}
    >
      <GripVertical size={15} />
      {children}
      <div className="flex shrink-0 items-center">
        <Hint label={label}>
          <button className="icon" aria-label={label} onClick={controls.onFocus}>
            {controls.focused ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>
        </Hint>
        <Popover.Root
          open={anchor !== null}
          onOpenChange={(open) => setAnchor(open ? "trigger" : null)}
        >
          <Hint label={t.panels}>
            <Popover.Trigger className="icon" aria-label={t.panels}>
              <Ellipsis size={16} />
            </Popover.Trigger>
          </Hint>
          <Popover.Portal>
            <Popover.Positioner
              anchor={
                point ? { getBoundingClientRect: () => new DOMRect(point.x, point.y) } : undefined
              }
              align={point ? "start" : "end"}
              sideOffset={point ? 0 : 4}
              className="z-50"
            >
              <Popover.Popup
                className="panel-actions dropdown-glass"
                aria-label={t.panels}
                finalFocus={false}
              >
                <Popover.Close onClick={() => controls.onSplit("x")}>
                  <Columns2 size={15} />
                  {t.right}
                </Popover.Close>
                <Popover.Close onClick={() => controls.onSplit("y")}>
                  <Rows2 size={15} />
                  {t.below}
                </Popover.Close>
                {controls.onHide && (
                  <Popover.Close
                    disabled={busy}
                    onClick={() =>
                      controls.onHide?.(
                        !!draft && keepHiddenDraft(registry, draft, dictation.pending(draft)),
                      )
                    }
                  >
                    <X size={15} />
                    {t.hide}
                  </Popover.Close>
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </div>
  );
}

function PanelActivity({ thread }: { thread: Thread | undefined }) {
  const t = useMessages().workspace;

  const activity = useAtomValue(threadActivityAtom, (result) =>
    thread && AsyncResult.isSuccess(result) ? result.value.threads[thread.id] : undefined,
  );
  if (thread?.paused)
    return (
      <span className="panel-status" title={t.paused}>
        <Pause size={14} />
        <span>{t.paused}</span>
      </span>
    );
  if (activity === "waiting")
    return (
      <span className="panel-status text-warning" title={t.approval}>
        <CirclePause size={14} />
        <span>{t.approval}</span>
      </span>
    );
  if (activity === "failed")
    return (
      <span className="panel-status text-danger" title={t.failed}>
        <CircleAlert size={14} />
        <span>{t.failed}</span>
      </span>
    );
  if (activity === "working")
    return (
      <span className="panel-status text-ember" title={t.working}>
        <LoaderCircle size={14} className="motion-safe:animate-spin" />
        <span>{t.working}</span>
      </span>
    );
  if (activity === "done")
    return (
      <span className="panel-status text-success" title={t.done}>
        <CircleCheck size={14} />
        <span>{t.done}</span>
      </span>
    );
  return null;
}

function NewThread({
  project,
  id,
  controls,
}: {
  readonly project: Project;
  readonly id: DraftId;
  readonly controls: PanelControls;
}) {
  const t = useMessages().workspace;

  const [setup = { provider: "claude" }, setSetup] = useAtom(draftSetup(id));
  const [request, start] = useAtom(startThreadAtom(id));
  const prefs = usePreferences();
  const fallback = ids.find((candidate) => prefs[candidate].enabled);
  const choice = projectModel(project);
  const preferred = choice && !setup.settings ? choice.provider : setup.provider;
  const provider = prefs[preferred].enabled ? preferred : (fallback ?? preferred);
  const busy = request.waiting;
  return (
    <section className="thread-chat" aria-label={t.newThread}>
      <PanelHead controls={controls} draft={id} busy={busy}>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t.newThread}</h2>
      </PanelHead>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <h1 className="my-auto flex flex-wrap items-baseline justify-center gap-x-1.5 text-center text-2xl tracking-tight">
          <span>{t.build}</span>
          <span className="flex min-w-0 max-w-full">
            <span className="truncate font-semibold" title={project.name}>
              {project.name}
            </span>
            {t.question}
          </span>
        </h1>
        <div className="thread-dock">
          <div className="space-y-3">
            <Composer
              projectId={project.id}
              draftKey={id}
              provider={provider}
              defaults={provider === choice?.provider ? choice : undefined}
              settings={provider === setup.provider ? (setup.settings ?? {}) : {}}
              configure={(settings) => setSetup({ provider, settings })}
              onProviderChange={(next, settings) => setSetup({ provider: next, settings })}
              pending={busy}
              onSend={(message) =>
                start({
                  ...message,
                  projectId: project.id,
                  provider,
                  textModel: availableTextModel(prefs),
                })
              }
            />
            {AsyncResult.isFailure(request) && !request.waiting && (
              <p role="alert" className="px-3 text-danger wrap-anywhere">
                {describe(t, request.cause)}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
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
        className="shrink-0 tabular-nums hover:text-ink"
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
        <span className="truncate">{t.since(thread.title, thread.baseCommit.slice(0, 8))}</span>
        <button className="icon" aria-label={t.refresh} onClick={refresh}>
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="max-h-[55vh] overflow-auto border-t border-line bg-canvas p-4 font-mono text-xs leading-5">
        {AsyncResult.isSuccess(changes) ? (
          changes.value ? (
            <Diff text={changes.value} />
          ) : (
            t.unchanged
          )
        ) : AsyncResult.isFailure(changes) ? (
          describe(t, changes.cause)
        ) : (
          t.reading
        )}
      </div>
    </Modal>
  );
}

function DictationFailure({ draftKey }: { draftKey: DraftKey }) {
  const t = useMessages().workspace;

  const dictation = useAtomValue(dictationControlAtom);
  const failure = useAtomValue(dictationAtom, (view) =>
    view.failure?.target === draftKey ? view.failure : null,
  );
  const openVoiceSettings = useAtomSet(voiceSettingsAtom);
  if (!failure) return null;
  return (
    <div role="alert" className="surface-glass flex items-center gap-2 text-sm text-danger">
      <MicOff size={15} className="shrink-0" />
      <span className="min-w-0 flex-1 wrap-anywhere">{failure.message}</span>
      {(failure.reason === "model" || failure.reason === "cleanup") && (
        <button type="button" className="secondary" onClick={() => openVoiceSettings(true)}>
          {t.voice}
        </button>
      )}
      <button
        type="button"
        className="icon"
        aria-label={t.dismissError}
        onClick={() => dictation.dismiss()}
      >
        <X size={14} />
      </button>
    </div>
  );
}

function Composer({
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
  onProviderChange,
  onSend,
  onStop,
}: {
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
  onSend: (input: TurnInput, followUp: FollowUp) => void;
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
  const usual = followUpFor(prefs.followUp, false);
  useCommands({
    "composer.sendAlternate": (event) => {
      const form = composer.current?.closest("form");
      if (!form || !(event.target instanceof Node) || !form.contains(event.target)) return false;
      otherWay.current = true;
      form.requestSubmit();
      return true;
    },
  });
  return (
    <form
      className="flex flex-col gap-3"
      aria-busy={pending || posting}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const { other, later } = submitWay(otherWay, () => form.requestSubmit());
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
            followUpFor(prefs.followUp, other),
          );
      }}
    >
      {pref.enabled && unavailable && (
        <p role="status" className="surface-glass text-xs text-warning">
          {t.missingModel}
        </p>
      )}
      <DictationFailure draftKey={draftKey} />
      <ImageAlert draftKey={draftKey} />
      <div ref={composer} className="thread-composer composer-glass grid min-w-0 gap-2" {...intake}>
        <VoiceIsland draftKey={draftKey} />
        <ComposerImages draftKey={draftKey} />
        <ComposerFiles draftKey={draftKey} />
        <PromptEditor
          suggestion={idle && suggest ? suggestion : undefined}
          projectId={projectId}
          draftKey={draftKey}
          name={name}
          pending={pending}
        />
        <div className="composer-controls flex items-center gap-1">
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
            <span className="text-xs text-muted">{t.enable(name)}</span>
          )}

          <AttachFiles draftKey={draftKey} disabled={pending} />
          <DictationButton draftKey={draftKey} disabled={pending} />
          {onStop && (
            <button
              type="button"
              className="thread-send stop"
              title={t.stop}
              aria-label={t.stop}
              onClick={onStop}
            >
              <Square size={14} fill="currentColor" />
            </button>
          )}
          {(!onStop || hasDraft) && (
            <button
              type="submit"
              className="thread-send"
              aria-label={onStop ? (usual === "queue" ? t.queue : t.sendNow) : t.send}
              aria-keyshortcuts="Enter"
              title={
                paused ? t.resume : onStop ? (usual === "queue" ? t.queue : t.sendNow) : t.sendHint
              }
              disabled={!canSend}
            >
              <ArrowUp size={19} strokeWidth={2.25} />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

function Chat({
  thread,
  controls,
  parent,
  onSelect,
}: {
  readonly thread: Thread;
  readonly controls: PanelControls;
  readonly parent: Thread | undefined;
  readonly onSelect: (thread: Thread) => void;
}) {
  const t = useMessages().workspace;

  const threadId = thread.id;
  const name = useProviderNames()[thread.provider];
  const [configured, configure] = useAtom(turnSettings(thread.id));
  const settings: TurnOptions = configured ?? thread.initialOptions ?? {};
  const mode = settings.mode ?? "ask";
  const [showChanges, setShowChanges] = useState(false);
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
  const [error, setError] = useState("");
  const [sending, setPending] = useState(false);
  // A message on its way to the agent, which can take a moment to accept it into its turn. Stop
  // and the answer to a permission stay usable meanwhile.
  const [posting, setPosting] = useState(false);
  // A change to the queue. The composer stays usable meanwhile, so it can take the focus after.
  const [arranging, setArranging] = useState(false);
  const pending = sending || pauseRequest.waiting;
  const pinned = useRef(true);
  const track =
    (busy: (value: boolean) => void) => async (action: Promise<Exit.Exit<void, unknown>>) => {
      busy(true);
      setError("");
      const result = await action;
      busy(false);
      if (Exit.isFailure(result)) setError(describe(t, result.cause));
      return Exit.isSuccess(result);
    };
  const handle = track(setPending);
  const post = track(setPosting);
  return (
    <section className="thread-chat" aria-label={t.conversation}>
      <PanelHead controls={controls} busy={pending}>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold tracking-tight" title={thread.title}>
            {thread.title}
          </h2>
          <div className="thread-meta flex items-center gap-3 text-xs text-muted">
            {parent && (
              <button
                type="button"
                className="max-w-64 truncate hover:text-ink hover:underline"
                title={t.openParent(parent.title)}
                onClick={() => onSelect(parent)}
              >
                {t.subagent(parent.title)}
              </button>
            )}
            <div className="thread-branch min-w-0" title={thread.branch + "\n" + thread.folder}>
              <GitBranch size={13} />
              <span className="truncate">{branchLabel(thread)}</span>
            </div>
            <ThreadUsage threadId={threadId} />
          </div>
        </div>
        <PanelActivity thread={thread} />
        <div
          className="thread-toolbox"
          data-open={toolsOpen}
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
            <button
              className="icon thread-tools-trigger"
              aria-label={t.tools}
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen(!toolsOpen)}
            >
              <Wrench size={15} />
            </button>
          </Hint>
          <div className="thread-tool-row" onClick={() => setToolsOpen(false)}>
            <Hint label={t.changes}>
              <button className="icon" aria-label={t.changes} onClick={() => setShowChanges(true)}>
                <FileDiff size={16} />
              </button>
            </Hint>
            <ThreadTools
              thread={thread}
              running={state ? undefined : running}
              pending={pending}
              cleanupFailed={pauseFailed}
              onPause={() => {
                setError("");
                pause(undefined);
              }}
              onResume={async () => {
                if (await handle(resume(undefined))) pause(Atom.Reset);
              }}
              onError={setError}
            />
          </div>
        </div>
        {showChanges && <Changes thread={thread} dismiss={() => setShowChanges(false)} />}
      </PanelHead>
      {state && AsyncResult.isFailure(state) ? (
        <p role="alert" className="flex-1 p-5 text-danger">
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
      <div className="thread-dock">
        {thread.paused ? (
          <p role="status" className="surface-glass flex items-center gap-2 text-sm text-muted">
            <Pause size={15} className="shrink-0" />
            {pauseFailed ? t.pauseError : t.resumeHint}
          </p>
        ) : (
          frozen && (
            <p role="alert" className="surface-glass flex items-center gap-2 text-sm text-warning">
              <TriangleAlert size={15} className="shrink-0" />
              {t.frozen}
            </p>
          )
        )}
        {permission && !thread.paused && (
          <div className="thread-permission dropdown-glass">
            <h3 className="flex items-center gap-2 font-medium">
              <ShieldQuestionMark size={17} className="text-ember" />
              {t.permission(name, permission.tool)}
            </h3>
            <pre>{permission.description}</pre>
            <div className="flex justify-end gap-2">
              {[false, true].map((allow) => (
                <button
                  key={String(allow)}
                  type="button"
                  className={allow ? "primary" : "secondary"}
                  disabled={pending}
                  onClick={() => void handle(respond({ requestId: permission.id, allow }))}
                >
                  {allow ? t.allow : t.deny}
                </button>
              ))}
            </div>
          </div>
        )}
        {pauseFailed && (
          <p className="surface-glass text-danger" role="alert">
            {describe(t, pauseRequest.cause)}
          </p>
        )}
        {error && (
          <p className="surface-glass text-danger" role="alert">
            {error}
          </p>
        )}
        {!state && (
          <QueuedMessages
            threadId={threadId}
            disabled={pending || arranging || !!thread.paused}
            handle={track(setArranging)}
            restore={(prompt) =>
              setDraft((current) => (current ? current + "\n\n" + prompt : prompt))
            }
          />
        )}
        <Composer
          projectId={thread.projectId}
          draftKey={threadId}
          provider={thread.provider}
          defaults={thread.defaultModel ? { model: thread.defaultModel } : undefined}
          settings={settings}
          configure={configure}
          pending={pending || !!state}
          posting={posting}
          paused={!!thread.paused}
          delegated={!!thread.parentThreadId}
          suggestion={suggestion}
          onStop={running && !thread.paused ? () => void handle(stop(undefined)) : undefined}
          onSend={async (message, followUp) => {
            pinned.current = true;
            if (await post(send({ ...message, followUp }))) {
              setDraft((current) => unsentText(current, message.prompt));
              setImages((current) => unsentImages(current, message.images));
              setFiles((current) => unsentFiles(current, message.files));
            }
          }}
        />
      </div>
    </section>
  );
}
