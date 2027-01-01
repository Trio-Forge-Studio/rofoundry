import { useMessages } from "../i18n/runtime.ts";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { type Asset, AssetKind, type AssetSample, type Project } from "@rofoundry/contracts";
import { generationProviders } from "@rofoundry/contracts/ipc";
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderInput,
  ImagePlus,
  Layers,
  LayoutGrid,
  LoaderCircle,
  PanelRight,
  PanelRightClose,
  AudioLines,
  Maximize2,
  Minimize2,
  Scan,
  Sparkles,
} from "../icons.tsx";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { formats, kindIcons } from "./catalogModel.ts";
import { useApiKeyStatus } from "../ApiKeys.tsx";
import { Button, IconButton, Pressable } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Count } from "../ui/count.tsx";
import { Textarea } from "../ui/input.tsx";
import { Segment, SegmentItem } from "../ui/segment.tsx";
import { Select } from "../ui/select.tsx";
import {
  type CreationSession,
  type CreatorStart,
  batchSizes,
  canReference,
  creatorState,
  generators,
  generateBatch,
  type SessionGenerator,
  makeRequest,
  maxKept,
  saveItems,
  sessionFor,
  sessionKey,
  startCreation,
  toggleKept,
} from "./creatorState.ts";
import type { AssetsApi } from "./useAssets.ts";
import { AudioPlayer } from "./AudioPlayer.tsx";
import { OriginalImage } from "./OriginalImage.tsx";

type Props = {
  project: Project;
  api: AssetsApi;
  active: boolean;
  start: CreatorStart | null;
  onModel: () => void;
  onCatalog: (saved?: readonly Asset[]) => void;
};

const suggestions = {
  thumbnail: [
    ["island", "Tropical island on a turquoise sea at sunrise"],
    ["space", "Violet planets in deep space with a glowing orbit"],
    ["lake", "Golden sunset over a mountain lake"],
  ],
  icon: [
    ["lightning", "Golden lightning bolt badge"],
    ["leaf", "Bright emerald leaf on a dark forest badge"],
    ["star", "A violet magic star with a silver outline"],
  ],
  image: [
    ["winter", "Snowy peaks at the frozen lake"],
    ["canyon", "Red canyon at dusk with layered cliffs"],
    ["coast", "Turquoise ocean and a lush green island"],
  ],
  music: [
    ["village", "A cozy ambient village theme with warm keys and a gentle melody"],
    ["arcade", "An upbeat chiptune loop for a retro arcade level"],
    ["battle", "An epic battle theme with driving drums and a tense melody"],
  ],
  sound: [
    ["coin", "A bright two-note chime for collecting a coin"],
    ["dash", "A short, airy whoosh for a quick dash"],
    ["rain", "Soft rain falling on a rooftop, seamless loop"],
  ],
} as const;

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function Art({ sample }: { sample: AssetSample }) {
  const Icon = kindIcons[sample.kind];
  return sample.preview.startsWith("data:image/png;base64,") ? (
    <img
      src={sample.preview}
      alt=""
      draggable={false}
      className="absolute size-full object-contain"
    />
  ) : (
    <Icon aria-hidden="true" size={20} />
  );
}

/** A small picture that opens its variation. */
function ArtTile({
  sample,
  className,
  children,
  ...props
}: ComponentProps<"button"> & { sample: AssetSample }) {
  return (
    <Pressable
      type="button"
      className={cn(
        "relative grid w-full place-items-center overflow-hidden rounded-md border border-edge bg-panel text-panel-muted outline-offset-1 hover:border-accent aria-pressed:outline-2 aria-pressed:outline-accent",
        sample.kind === "thumbnail" ? "aspect-video" : "aspect-square",
        className,
      )}
      {...props}
    >
      <Art sample={sample} />
      {children}
    </Pressable>
  );
}

/** The line above the takes and above the prompt. */
function Heading({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between px-0.5 text-xs text-panel-soft">
      {children}
    </div>
  );
}

const headingTitle = "flex items-center gap-2 text-sm font-medium text-ink";

function FocusMedia({ sample, file }: { sample: AssetSample; file: AssetsApi["file"] }) {
  return (
    <div
      className={cn(
        "relative grid place-items-center overflow-hidden rounded-lg border border-edge bg-panel text-panel-muted shadow-lg *:[img]:absolute *:[img]:size-full *:[img]:object-contain",
        sample.kind === "thumbnail"
          ? "aspect-video w-[min(calc(100%-86px),177.777cqh)]"
          : "aspect-square w-[min(calc(100%-86px),100cqh)]",
      )}
    >
      <OriginalImage sample={sample} file={file} />
    </div>
  );
}

function KeepButton({
  sample,
  kept,
  toggle,
  size = "md",
  disabled,
  saved,
}: {
  sample: AssetSample;
  kept: boolean;
  toggle: (sample: AssetSample) => void;
  /** `icon` has no label, and lies over the picture. */
  size?: "md" | "sm" | "icon";
  disabled: boolean;
  saved: boolean;
}) {
  const t = useMessages();
  const props = {
    type: "button",
    "aria-pressed": kept || saved,
    "aria-label": saved ? t.assets.isSaved(sample.name) : t.assets.keepNamed(sample.name),
    title: saved ? t.assets.savedCatalog : kept ? t.assets.removeKeptKey : t.assets.keepKey,
    onClick: () => toggle(sample),
    disabled: disabled || saved,
  } as const;
  const icon = saved ? <Check size={14} /> : <Bookmark size={14} filled={kept} />;
  if (size === "icon")
    return (
      <IconButton tone="keep" className="absolute top-1.5 right-1.5" {...props}>
        {icon}
      </IconButton>
    );
  return (
    <Button
      variant="keep"
      size={size === "sm" ? "xs" : "md"}
      className={size === "sm" ? "min-w-20" : undefined}
      {...props}
    >
      {icon}
      {saved ? t.assets.saved : kept ? t.assets.selected : t.assets.keep}
    </Button>
  );
}

export function Creator({ project, api, active, start, onCatalog, onModel }: Props) {
  const t = useMessages();
  const registry = useContext(RegistryContext);
  const labels = t.assets.generators;
  const atom = creatorState(project.id);
  const state = useAtomValue(atom);
  const { kind, revision, tray } = state;
  const [expandedFor, setExpandedFor] = useState<CreatorStart | null>(null);
  const expanded = !!start && expandedFor === start;
  const key = sessionKey(state);
  const session = sessionFor(state);
  const provider = generationProviders.find((value) => value === session.generator);
  const keys = useApiKeyStatus(project.id, !!provider && active);
  const source = provider && keys?.ok ? keys.sources[provider] : undefined;
  const needsKey = !!provider && (!source || source === "missing");
  const { prompt, batches, kept, pending, reference, board } = session;
  const results = batches.flatMap((batch) => batch.results);
  const variations = revision ? [revision.source, ...results] : results;
  const index = variations.findIndex((sample) => sample.id === session.selected);
  const selected = variations[index];
  const audio = kind === "sound" || kind === "music";
  const shortlist = audio && !revision && results.length > 1;
  const base = !!revision && selected?.id === revision.source.id;
  const isKept = (sample: AssetSample) => kept.some(({ id }) => id === sample.id);
  const atLimit = kept.length >= maxKept;
  const keepDisabled = (sample: AssetSample) => pending === "save" || (atLimit && !isKept(sample));
  const batch = batches.findIndex((group) => group.results.some(({ id }) => id === selected?.id));

  const [example, setExample] = useState<{ key: string; text: string }>();
  const [undo, setUndo] = useState<{ key: string; before: string; after: string }>();
  function insertExample(text: string) {
    setUndo({ key, before: prompt, after: text });
    edit({ prompt: text });
    setExample(undefined);
    field.current?.focus();
  }
  const stage = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const trayToggle = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const trayId = useId();
  const TypeIcon = kindIcons[kind];

  useLayoutEffect(() => {
    if (!active) return;
    const current = registry.get(atom);
    if (start && current.start !== start) {
      registry.set(atom, startCreation(current, start));
      field.current?.focus({ preventScroll: true });
    } else if (current.completed?.start === start) {
      registry.set(atom, { ...current, completed: null });
      onCatalog(current.completed.saved);
    }
  }, [active, atom, onCatalog, registry, start, state.completed]);

  useLayoutEffect(() => {
    if (active && audio) {
      stage.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" });
    }
    const current = strip.current;
    const tile = current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (current && tile) {
      current.scrollLeft = tile.offsetLeft - (current.clientWidth - tile.clientWidth) / 2;
    }
  }, [active, audio, board, expanded, tray, selected?.id]);

  function writeSession(id: string, change: (previous: CreationSession) => CreationSession) {
    const current = registry.get(atom);
    const existing = current.sessions[id];
    if (!existing && sessionKey(current) !== id) return;
    const next = change(existing ?? sessionFor(current));
    registry.set(atom, { ...current, sessions: { ...current.sessions, [id]: next } });
  }

  function edit(changes: Partial<CreationSession>) {
    writeSession(key, (old) => ({ ...old, ...changes }));
  }

  function show(sample: AssetSample) {
    edit({ selected: sample.id, board: false });
    stage.current?.focus({ preventScroll: true });
  }

  function step(direction: number) {
    if (variations.length < 2) return;
    const next = variations[(index + direction + variations.length) % variations.length];
    if (next) show(next);
  }

  function keep(sample: AssetSample) {
    writeSession(key, (old) =>
      old.pending === "save" ? old : { ...old, kept: toggleKept(old, sample, !!revision) },
    );
  }

  function setTray(open: boolean) {
    const current = registry.get(atom);
    registry.set(atom, { ...current, tray: open });
    if (!open) trayToggle.current?.focus({ preventScroll: true });
  }

  async function generate() {
    const current = registry.get(atom);
    if (sessionKey(current) !== key) return;
    const from = sessionFor(current);
    const request = makeRequest(current.kind, from);
    if (!request.prompt || from.pending || needsKey) return;
    writeSession(key, (old) => ({ ...old, pending: "generate", error: "" }));
    const { results: samples, error } = await generateBatch(request, api.generate);
    const first = samples[0];
    if (!first) {
      writeSession(key, (old) => ({
        ...old,
        pending: null,
        error,
      }));
      return;
    }
    writeSession(key, (old) => ({
      ...old,
      pending: null,
      error,
      batches: [...old.batches, { prompt: request.prompt, results: samples }],
      selected: first.id,
      board: false,
      reference: old.reference === from.reference ? null : old.reference,
    }));
  }

  async function save() {
    const current = registry.get(atom);
    if (sessionKey(current) !== key) return;
    const from = sessionFor(current);
    const direct = audio && !shortlist && selected && !base && !from.saved.includes(selected.id);
    const items = saveItems(direct ? [selected] : from.kept, api.assets, current.revision);
    if (!items.length || from.pending) return;
    writeSession(key, (old) => ({ ...old, pending: "save", error: "" }));
    try {
      const saved = await api.save(items);
      writeSession(key, (old) => ({
        ...old,
        pending: null,
        kept: [],
        saved: [...old.saved, ...items.map(({ sampleId }) => sampleId)],
      }));
      const latest = registry.get(atom);
      if (sessionKey(latest) === key && latest.start === current.start) {
        const sessions = { ...latest.sessions };
        if (latest.revision) {
          delete sessions[key];
        }
        registry.set(atom, {
          ...latest,
          revision: null,
          sessions,
          completed: { start: current.start, saved },
        });
      }
    } catch (error) {
      writeSession(key, (old) => ({ ...old, pending: null, error: message(error) }));
    }
  }

  async function download(sample: AssetSample) {
    try {
      const { data, mime } = await api.file(sample.id);
      const href = URL.createObjectURL(new Blob([Uint8Array.fromBase64(data)], { type: mime }));
      const link = document.createElement("a");
      link.href = href;
      link.download = `${sample.name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "_")}.${formats[mime].toLowerCase()}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (error) {
      writeSession(key, (old) => ({ ...old, error: message(error) }));
    }
  }

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (!active || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (
      event.target instanceof Element &&
      event.target.closest('[role="listbox"], [role="combobox"]')
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (expanded) {
        setExpandedFor(null);
      } else if (board) {
        edit({ board: false });
        stage.current?.focus({ preventScroll: true });
      } else {
        onCatalog();
      }
      return;
    }
    if (
      !(event.target instanceof HTMLElement) ||
      !stage.current?.contains(event.target) ||
      event.target.closest("textarea, input, select, audio, [contenteditable]")
    )
      return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (audio && event.key === " " && event.target === stage.current) {
      event.preventDefault();
      if (!event.repeat)
        stage.current.querySelector<HTMLButtonElement>('[data-action="play"]')?.click();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    } else if (
      event.key.toLowerCase() === "k" &&
      selected &&
      !base &&
      (!audio || shortlist) &&
      !event.repeat
    ) {
      event.preventDefault();
      keep(selected);
    }
  }

  const saveButton = (props?: Pick<ComponentProps<typeof Button>, "variant" | "className">) => (
    <Button
      type="button"
      variant="primary"
      {...props}
      disabled={!!pending || !kept.length}
      onClick={save}
      title={revision ? t.assets.saveRevisionHint : t.assets.saveDraftsHint}
    >
      {pending === "save" ? (
        <LoaderCircle className="animate-spin" size={15} />
      ) : (
        <FolderInput size={15} />
      )}
      {pending === "save"
        ? t.assets.saving
        : revision
          ? t.assets.saveRevision
          : t.assets.saveCatalog}
    </Button>
  );

  const empty = (
    <div
      className={cn(
        "grid justify-items-center gap-1.5 text-center text-muted",
        !audio && "flex-1 content-center py-7.5",
      )}
    >
      {audio ? (
        <AudioLines size={32} className="mb-2.5 text-accent" />
      ) : (
        <TypeIcon size={32} className="mb-2.5 text-accent" />
      )}
      <h2 className="text-xl font-semibold text-ink">
        {pending === "generate"
          ? kind === "music"
            ? t.assets.composing
            : t.assets.generatingVariations
          : t.assets.create[kind]}
      </h2>
      {pending !== "generate" && (
        <>
          <p>
            {kind === "music"
              ? t.assets.musicHint
              : kind === "sound"
                ? t.assets.soundHint
                : t.assets.firstBatch}
          </p>
          <div className="mt-3.5 flex flex-wrap justify-center gap-2">
            {suggestions[kind].map(([title, text]) => (
              <Button
                type="button"
                key={title}
                variant="outline"
                onClick={() => {
                  if (prompt.trim()) setExample({ key, text });
                  else insertExample(text);
                }}
              >
                {t.assets.suggestions[title]}
              </Button>
            ))}
          </div>
          {example?.key === key && (
            <div className="mt-3.5 flex flex-wrap justify-center gap-2">
              <Button onClick={() => insertExample(example.text)}>{t.workspace.replaceText}</Button>
              <Button
                disabled={prompt.length + example.text.length >= 2000}
                onClick={() => insertExample(prompt + "\n" + example.text)}
              >
                {t.workspace.appendText}
              </Button>
              <Button onClick={() => setExample(undefined)}>{t.workspace.cancel}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );

  const alone = expanded && !audio && !board && !!selected;
  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas text-sm leading-normal text-ink"
      onKeyDown={handleKeys}
    >
      <div
        className={cn(
          "flex flex-none items-center justify-center gap-3 border-b border-line bg-panel px-5 py-2",
          alone && "hidden",
        )}
      >
        <div
          className="flex min-w-0 flex-1 scrollbar-none items-center justify-center-safe gap-1 overflow-auto p-0.75"
          role="group"
          aria-label={t.assets.assetType}
        >
          {AssetKind.literals.map((value) => {
            const Icon = kindIcons[value];
            return (
              <Button
                type="button"
                key={value}
                variant="tab"
                aria-pressed={value === kind}
                onClick={() => {
                  if (value === "model") return onModel();
                  setExpandedFor(null);
                  const current = registry.get(atom);
                  if (current.kind !== value) {
                    registry.set(atom, { ...current, kind: value, revision: null });
                  }
                }}
              >
                <Icon size={15} />
                {value === "model" ? "3D" : t.assets.kinds[value]}
              </Button>
            );
          })}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-5 pb-5 outline-none max-lg:px-4 max-lg:pb-4 2xl:px-6.5 2xl:pb-6",
            audio && "gap-5 pt-6 short:gap-3 short:pt-5 squat:gap-2 squat:py-2.5",
          )}
          ref={stage}
          tabIndex={-1}
          aria-label={t.assets.assetVariations}
        >
          {((!audio && selected) || revision) && (
            <div
              className={cn(
                "mx-auto flex w-full flex-none items-center gap-2",
                audio ? "min-h-8 max-w-[795px]" : "min-h-15 max-w-[1120px] squat:min-h-12",
              )}
            >
              <h2 className="truncate font-semibold">
                {revision
                  ? t.assets.reviseVersion(revision.name, revision.previous.version)
                  : board
                    ? t.assets.allBatches
                    : batch >= 0
                      ? t.assets.batch((batch + 1).toLocaleString(t.tag))
                      : t.assets.createKind(t.assets.kinds[kind])}
              </h2>
              {!!results.length && !revision && (
                <span className="flex-none text-xs text-muted tabular-nums">
                  · {t.assets.variations(results.length, t.tag)}
                </span>
              )}
              {revision && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setExpandedFor(null);
                    registry.set(atom, { ...registry.get(atom), revision: null });
                  }}
                >
                  {t.assets.exitRevision}
                </Button>
              )}
              <div className="min-w-0 flex-1" />
              {!audio && (
                <>
                  {!board && (
                    <IconButton
                      size="lg"
                      type="button"
                      aria-label={expanded ? t.assets.exitExpanded : t.assets.expand}
                      title={expanded ? t.assets.exitExpandedKey : t.assets.expand}
                      onClick={() => setExpandedFor(expanded ? null : start)}
                    >
                      {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    </IconButton>
                  )}
                  <Segment aria-label={t.assets.variationView}>
                    <SegmentItem
                      tone="accent"
                      aria-label={t.assets.focusView}
                      title={t.assets.focusView}
                      aria-pressed={!board}
                      onClick={() => edit({ board: false })}
                    >
                      <Scan size={15} /> {t.assets.focus}
                    </SegmentItem>
                    <SegmentItem
                      tone="accent"
                      aria-label={t.assets.allVariations}
                      title={t.assets.allVariations}
                      aria-pressed={board}
                      disabled={!results.length}
                      onClick={() => {
                        setExpandedFor(null);
                        edit({ board: true });
                      }}
                    >
                      <LayoutGrid size={15} /> {t.assets.board}
                    </SegmentItem>
                  </Segment>
                  <Button
                    type="button"
                    variant="outline"
                    ref={trayToggle}
                    aria-expanded={tray}
                    aria-controls={trayId}
                    onClick={() => setTray(!tray)}
                  >
                    <PanelRight size={15} /> {kept.length ? t.assets.keptVariations : t.assets.kept}{" "}
                    <Count>{kept.length}</Count>
                  </Button>
                  {board && !tray && kept.length > 0 && saveButton({ variant: "secondary" })}
                </>
              )}
            </div>
          )}
          {audio ? (
            <div className="mx-auto flex w-full max-w-[795px] shrink-0 grow flex-col justify-center-safe gap-5 short:gap-3 squat:gap-2.5">
              {selected ? (
                <>
                  {active && (
                    <AudioPlayer
                      fit={variations.length > 1 ? "takes" : "window"}
                      sample={selected}
                      file={api.file}
                      label={
                        base
                          ? t.assets.original
                          : t.assets.take((index + (revision ? 0 : 1)).toLocaleString(t.tag))
                      }
                      actions={
                        <>
                          <IconButton
                            type="button"
                            size="lg"
                            title={t.assets.download}
                            aria-label={t.assets.downloadNamed(selected.name)}
                            onClick={() => download(selected)}
                          >
                            <Download size={16} />
                          </IconButton>
                          {!base && (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={
                                !!pending ||
                                (shortlist ? !kept.length : session.saved.includes(selected.id))
                              }
                              onClick={save}
                            >
                              {pending === "save" ? (
                                <LoaderCircle size={15} className="animate-spin" />
                              ) : (
                                <FolderInput size={15} />
                              )}
                              {pending === "save"
                                ? t.assets.saving
                                : revision
                                  ? t.assets.saveRevision
                                  : shortlist
                                    ? t.assets.saveKept(kept.length)
                                    : session.saved.includes(selected.id)
                                      ? t.assets.saved
                                      : t.assets.saveCatalog}
                            </Button>
                          )}
                        </>
                      }
                    />
                  )}
                  {variations.length > 1 && (
                    <div className="flex min-h-21 flex-1 flex-col">
                      <Heading>
                        <h3 className={headingTitle}>
                          {t.assets.takes} <Count>{results.length.toLocaleString(t.tag)}</Count>
                        </h3>
                        <span>
                          {revision
                            ? t.assets.selectTake
                            : atLimit
                              ? t.assets.saveTakes
                              : t.assets.keepTakes}
                        </span>
                      </Heading>
                      <div
                        className="-mr-2.5 flex-1 scrollbar-gutter-stable overflow-auto p-0.5 contain-size"
                        role="group"
                        aria-label={t.assets.audioTakes}
                      >
                        {variations.map((sample, position) => {
                          const number = position + (revision ? 0 : 1);
                          const current = sample.id === selected.id;
                          return (
                            <div
                              key={sample.id}
                              className={cn(
                                "flex items-center gap-3 rounded-md border pr-2 text-muted",
                                current
                                  ? "border-ember/34 bg-ember/11"
                                  : "border-transparent hover:bg-panel",
                              )}
                              data-current={current}
                            >
                              <Pressable
                                type="button"
                                className="flex h-10 min-w-0 flex-1 items-center gap-3 rounded-md pl-3 text-left -outline-offset-2"
                                aria-pressed={current}
                                onClick={() => show(sample)}
                                title={t.assets.selectTakeHint(sample.prompt)}
                              >
                                <span className={current ? "text-accent" : undefined}>
                                  {current ? <AudioLines size={16} /> : <TypeIcon size={15} />}
                                </span>
                                <strong className="min-w-14 flex-none font-medium text-ink">
                                  {number
                                    ? t.assets.take(number.toLocaleString(t.tag))
                                    : t.assets.original}
                                </strong>
                                <span className="truncate">{sample.prompt}</span>
                                <small className="ml-auto text-xs whitespace-nowrap">
                                  {labels[sample.generator]}
                                </small>
                              </Pressable>
                              {shortlist && (
                                <KeepButton
                                  sample={sample}
                                  kept={isKept(sample)}
                                  toggle={keep}
                                  size="sm"
                                  disabled={keepDisabled(sample)}
                                  saved={session.saved.includes(sample.id)}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                empty
              )}
            </div>
          ) : board ? (
            <div className="mx-auto mb-2.5 min-h-37 w-full max-w-[1120px] flex-1 overflow-auto p-1">
              {batches.toReversed().map((group, offset) => (
                <section
                  key={group.results[0]?.id}
                  className="mb-4 not-first:border-t not-first:border-line not-first:pt-3.5"
                >
                  <h3
                    className="mb-2.5 flex items-center gap-2 text-sm font-semibold whitespace-nowrap"
                    title={group.prompt}
                  >
                    <Layers size={14} />
                    {t.assets.batch((batches.length - offset).toLocaleString(t.tag))}
                    <span className="truncate text-xs font-normal text-muted">{group.prompt}</span>
                  </h3>
                  <div
                    className={cn(
                      "grid gap-3.5",
                      kind === "thumbnail"
                        ? "grid-cols-[repeat(auto-fill,minmax(min(100%,176px),1fr))]"
                        : "grid-cols-[repeat(auto-fill,minmax(min(100%,144px),1fr))]",
                    )}
                  >
                    {group.results.map((sample) => (
                      <div className="relative min-w-0" key={sample.id}>
                        <ArtTile
                          sample={sample}
                          aria-label={t.assets.view(sample.name)}
                          aria-pressed={selected?.id === sample.id}
                          onClick={() => show(sample)}
                        />
                        <KeepButton
                          sample={sample}
                          kept={isKept(sample)}
                          toggle={keep}
                          disabled={keepDisabled(sample)}
                          saved={session.saved.includes(sample.id)}
                          size="icon"
                        />
                        <p className="mt-1.5 truncate text-xs" title={sample.name}>
                          {sample.name}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : selected ? (
            <>
              <div className="flex min-h-[170px] flex-1 items-center justify-center gap-3 @container-size">
                <IconButton
                  type="button"
                  tone="outline"
                  size="lg"
                  shape="round"
                  className={variations.length === 1 ? "hidden" : undefined}
                  aria-label={t.assets.previous}
                  title={t.assets.previousKey}
                  disabled={variations.length < 2}
                  onClick={() => step(-1)}
                >
                  <ChevronLeft size={17} />
                </IconButton>
                {active && <FocusMedia key={selected.id} sample={selected} file={api.file} />}
                <IconButton
                  type="button"
                  tone="outline"
                  size="lg"
                  shape="round"
                  className={variations.length === 1 ? "hidden" : undefined}
                  aria-label={t.assets.next}
                  title={t.assets.nextKey}
                  disabled={variations.length < 2}
                  onClick={() => step(1)}
                >
                  <ChevronRight size={17} />
                </IconButton>
              </div>
              <div className="flex min-h-12 flex-none items-center justify-center gap-2 squat:min-h-9">
                <span className="flex-none text-xs text-muted tabular-nums" aria-live="polite">
                  {base
                    ? t.assets.baseRevision
                    : `${(index + (revision ? 0 : 1)).toLocaleString(t.tag)} / ${results.length.toLocaleString(t.tag)}`}
                </span>
                <strong className="truncate font-medium" title={selected.name}>
                  {selected.name}
                </strong>
                <span className="flex-none text-xs text-muted tabular-nums">
                  {formats[selected.mime]}
                </span>
                <IconButton
                  type="button"
                  size="lg"
                  title={t.assets.downloadVariation}
                  aria-label={t.assets.downloadNamed(selected.name)}
                  onClick={() => download(selected)}
                >
                  <Download size={15} />
                </IconButton>
                {!base && (
                  <KeepButton
                    sample={selected}
                    kept={isKept(selected)}
                    toggle={keep}
                    disabled={keepDisabled(selected)}
                    saved={session.saved.includes(selected.id)}
                  />
                )}
                {!tray && kept.length > 0 && saveButton()}
              </div>
              {variations.length > 1 && (
                <div
                  className={cn(
                    "relative mx-auto mb-2 flex max-w-full flex-none gap-2 overflow-x-auto px-1 py-1.5 squat:mb-1",
                    alone && "hidden",
                  )}
                  ref={strip}
                  role="group"
                  aria-label={t.assets.filmstrip}
                >
                  {variations.map((sample, position) => (
                    <ArtTile
                      key={sample.id}
                      sample={sample}
                      className={cn(
                        "flex-none rounded-sm",
                        kind === "thumbnail"
                          ? "w-[clamp(60px,7vw,90px)] squat:w-[64px]"
                          : "w-[clamp(42px,6.5vh,60px)]",
                      )}
                      title={revision && position === 0 ? t.assets.original : sample.name}
                      aria-label={t.assets.viewVariation(
                        (position + 1).toLocaleString(t.tag),
                        sample.name,
                      )}
                      aria-pressed={sample.id === selected.id}
                      onClick={() => show(sample)}
                    >
                      {revision && position === 0 && (
                        <span className="absolute bottom-0.5 left-0.5 rounded-xs bg-panel px-1 text-2xs font-medium text-panel-ink">
                          v{revision.previous.version}
                        </span>
                      )}
                      {isKept(sample) && (
                        <span className="absolute top-0.75 right-0.75 rounded-full bg-success-panel p-0.75 text-success-ink">
                          <Check size={10} />
                        </span>
                      )}
                    </ArtTile>
                  ))}
                </div>
              )}
            </>
          ) : (
            empty
          )}
          {expanded && session.error && (
            <p className="mt-1.5 text-xs leading-normal wrap-anywhere text-danger-ink" role="alert">
              {session.error}
            </p>
          )}
          <form
            className={cn(
              "mx-auto w-full max-w-[795px] flex-none rounded-xl border border-edge bg-panel p-3.5 text-panel-ink shadow-sm focus-within:border-accent squat:py-2",
              alone && "hidden",
            )}
            onSubmit={(event) => {
              event.preventDefault();
              void generate();
            }}
          >
            <Heading>
              <strong className={headingTitle}>{t.assets.promptFor(t.assets.kinds[kind])}</strong>
              {undo?.key === key && undo.after === prompt && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    edit({ prompt: undo.before });
                    setUndo(undefined);
                    field.current?.focus();
                  }}
                >
                  {t.workspace.undoAction}
                </Button>
              )}
              {!audio && <span>{kind === "thumbnail" ? "16:9 · PNG" : t.assets.square}</span>}
              {kind === "music" && <span>{t.assets.loopLength}</span>}
            </Heading>
            <Textarea
              variant="bare"
              className="mb-2 block field-sizing-content max-h-[22vh] min-h-12 w-full squat:min-h-6.5"
              ref={field}
              aria-label={t.assets.generationPrompt}
              placeholder={t.assets.placeholders[kind]}
              value={prompt}
              rows={2}
              maxLength={2000}
              onChange={(event) => edit({ prompt: event.target.value })}
              onKeyDown={(event) => {
                if (
                  undo?.key === key &&
                  undo.after === prompt &&
                  (event.ctrlKey || event.metaKey) &&
                  event.key.toLowerCase() === "z" &&
                  !event.shiftKey
                ) {
                  event.preventDefault();
                  edit({ prompt: undo.before });
                  setUndo(undefined);
                  return;
                }
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void generate();
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {canReference(kind, session.generator) && (selected || reference) && (
                <Button
                  type="button"
                  variant="outline"
                  className="max-w-[min(185px,100%)]"
                  aria-pressed={!!reference}
                  title={
                    reference ? t.assets.removeReference(reference.name) : t.assets.referenceHint
                  }
                  onClick={() => edit({ reference: reference ? null : (selected ?? null) })}
                >
                  {reference ? (
                    <Check size={14} />
                  ) : audio ? (
                    <AudioLines size={14} />
                  ) : (
                    <ImagePlus size={14} />
                  )}
                  <span className="truncate">
                    {reference ? reference.name : t.assets.reference}
                  </span>
                </Button>
              )}
              <div className="min-w-0 flex-1" />
              <Select<SessionGenerator>
                label={t.assets.generator}
                disabled={!!pending}
                value={session.generator}
                items={generators[kind].map((value) => ({ value, label: labels[value] }))}
                onValueChange={(generator) =>
                  edit({
                    generator,
                    reference: null,
                    count: 1,
                    error: "",
                  })
                }
              />
              <Select
                label={t.assets.batchSize}
                disabled={!!pending}
                value={String(session.count)}
                items={batchSizes.map((count) => ({
                  value: String(count),
                  label: t.assets.results(count),
                }))}
                onValueChange={(next) => {
                  const count = batchSizes.find((value) => String(value) === next);
                  if (count) edit({ count });
                }}
              />
              <Button
                type="submit"
                variant="primary"
                title={t.assets.generateKey}
                aria-keyshortcuts="Control+Enter Meta+Enter"
                disabled={!!pending || !prompt.trim() || needsKey}
              >
                {pending === "generate" ? (
                  <LoaderCircle className="animate-spin" size={15} />
                ) : (
                  <Sparkles size={15} />
                )}
                {pending === "generate" ? t.assets.generating : t.assets.generate}
              </Button>
            </div>
            {needsKey ? (
              <p className="mt-2 text-xs leading-normal text-panel-soft tabular-nums" role="status">
                {!keys ? t.assets.checkingKeys : !keys.ok ? t.assets.keyError : t.assets.addKey}
              </p>
            ) : (
              <p className="mt-2 text-xs leading-normal text-panel-soft tabular-nums">
                {t.assets.recipient(
                  session.generator === "openai" || session.generator === "chatgpt"
                    ? "OpenAI"
                    : session.generator === "google"
                      ? "Google"
                      : labels[session.generator],
                  !!reference,
                )}{" "}
                {session.generator === "chatgpt"
                  ? t.assets.plan
                  : t.assets.charges(source === "override", session.count)}
              </p>
            )}
            {!expanded && session.error && (
              <p
                className="mt-1.5 text-xs leading-normal wrap-anywhere text-danger-ink"
                role="alert"
              >
                {session.error}
              </p>
            )}
          </form>
        </div>
        {!audio && selected && (
          <aside
            className="flex min-h-0 w-[clamp(170px,19.5vw,246px)] flex-none flex-col overflow-hidden border-l border-line bg-panel px-3.5 text-panel-ink"
            id={trayId}
            aria-label={t.assets.keptVariations}
            hidden={!tray}
          >
            <div className="flex flex-none items-center gap-2 py-2.5">
              <Bookmark size={15} className="text-success-ink" />
              <h2 className="font-semibold">{t.assets.keptVariations}</h2>
              <Count>{kept.length}</Count>
              <div className="min-w-0 flex-1" />
              <IconButton
                type="button"
                aria-label={t.assets.closeKept}
                title={t.assets.closeKept}
                onClick={() => setTray(false)}
              >
                <PanelRightClose size={15} />
              </IconButton>
            </div>
            <div className="-mx-0.75 min-h-0 flex-1 overflow-auto px-0.75 py-1">
              {!kept.length && (
                <p className="mx-1.5 my-2.5 text-center text-xs leading-normal text-panel-muted">
                  {t.assets.keepHint}
                </p>
              )}
              {kept.map((sample) => (
                <div
                  className={cn("mb-2.5", kind !== "thumbnail" && "flex items-center gap-2.5")}
                  key={sample.id}
                >
                  <ArtTile
                    sample={sample}
                    className={kind === "thumbnail" ? undefined : "w-[52px] flex-none"}
                    aria-label={t.assets.viewKept(sample.name)}
                    aria-pressed={selected?.id === sample.id}
                    onClick={() => show(sample)}
                  />
                  <div
                    className={cn(
                      "mt-1 flex items-center justify-between gap-2 text-xs",
                      kind !== "thumbnail" && "min-w-0 flex-1",
                    )}
                  >
                    <span className="truncate" title={sample.name}>
                      {sample.name}
                    </span>
                    <IconButton
                      type="button"
                      aria-label={t.assets.removeNamed(sample.name)}
                      title={t.assets.removeKept}
                      disabled={pending === "save"}
                      onClick={() => keep(sample)}
                    >
                      <Bookmark size={14} filled />
                    </IconButton>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex-none border-t border-line pt-3 pb-4">
              {saveButton({ className: "w-full" })}
              <p className="mt-2 text-center text-2xs text-panel-muted">
                {revision
                  ? t.assets.keepOne
                  : atLimit
                    ? t.assets.makeRoom(maxKept)
                    : t.assets.saveHint}
              </p>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
