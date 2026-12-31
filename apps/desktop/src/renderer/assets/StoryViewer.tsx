import { messagesAtom, registry, useMessages } from "../i18n/runtime.ts";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { StoryBundle, StoryControl, StoryNode, ThreadId } from "@rofoundry/contracts";
import { cva } from "class-variance-authority";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  LoaderCircle,
  MessageSquarePlus,
  Monitor,
  MousePointer2,
  Pin,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Tablet,
  X,
} from "../icons.tsx";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
} from "react";
import { runtime, Session } from "../atoms.ts";
import { draftMessage } from "../drafts.ts";
import { keepSurface, mountStory, takeSurface } from "../storyPlayer.ts";
import { storyThumbnail, type Story } from "./storyCache.ts";
import {
  hits,
  pick,
  pathOf,
  appendStoryComments,
  type StoryComment,
  type Selection,
} from "../storyScene.ts";
import { Select } from "../ui/select.tsx";
import { Button, IconButton } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Count } from "../ui/count.tsx";
import { Checkbox, Input, Textarea } from "../ui/input.tsx";
import { CatalogBar } from "./CatalogParts.tsx";

type Props = {
  threadId: ThreadId;
  story: string;
  onThread: (id: ThreadId) => void;
};

const devices = {
  Desktop: { width: 960, height: 540, icon: Monitor },
  Tablet: { width: 1024, height: 768, icon: Tablet },
  Phone: { width: 390, height: 844, icon: Smartphone },
} as const;
type Device = keyof typeof devices;
type Player = Awaited<ReturnType<typeof mountStory>>;
type SessionState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "play"; player: Player }
  | { kind: "comment"; player: Player; nodes: readonly StoryNode[]; selection?: Selection };

const statusVariants = cva("wrap-anywhere whitespace-pre-wrap", {
  variants: {
    tone: { neutral: "text-muted", danger: "max-h-full overflow-auto text-danger" },
    place: {
      page: "m-auto max-w-full p-4",
      /** In the middle of the stage. */
      stage: "absolute inset-0 m-auto size-fit max-w-full p-4",
      /** In a corner of the stage, over the last picture of the story. */
      poster: "absolute bottom-2 left-2 z-1 rounded-sm border border-line bg-panel px-2.5 py-1.5",
    },
  },
});

function Loading({ poster, children }: { poster: boolean; children: string }) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-center justify-center gap-2",
        statusVariants({ tone: "neutral", place: poster ? "poster" : "stage" }),
      )}
    >
      <LoaderCircle size={16} className="animate-spin" />
      {children}
    </div>
  );
}

function StoryPin({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "grid size-5.5 flex-none place-items-center rounded-full bg-ember text-2xs font-bold text-on-ember",
        className,
      )}
      {...props}
    />
  );
}

function InspectorSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-none flex-col gap-3 border-line py-4 not-first:border-t">
      <h3 className="flex items-center gap-2 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function InspectorText(props: ComponentProps<"p">) {
  return <p className="wrap-anywhere whitespace-pre-wrap text-muted" {...props} />;
}

const storySource = (threadId: ThreadId, story: string, rebuild: boolean) =>
  runtime
    .atom(
      Stream.unwrap(
        Session.useSync(({ client }) => {
          const cached = takeSurface(threadId, story);
          return client
            .storyBundle({
              threadId,
              story,
              rebuild,
              ...(cached && !rebuild && { cachedRevision: cached.revision }),
            })
            .pipe(
              Stream.map((bundle) => ({
                id: bundle.id,
                revision: bundle.revision,
                threadId,
                story,
                canvas: !bundle.id && cached ? cached.canvas : document.createElement("canvas"),
              })),
            );
        }),
      ),
    )
    .pipe(Atom.setIdleTTL(0));

export default function StoryViewer(props: Props) {
  const t = useMessages();
  const { threadId, story } = props;
  const [revision, restart] = useState(0);
  const source = useMemo(
    () => storySource(threadId, story, revision > 0),
    [threadId, story, revision],
  );
  const result = useAtomValue(source);
  const [pins, setPins] = useState<readonly StoryComment[]>([]);
  const setDraft = useAtomSet(draftMessage(threadId));
  function toDraft(current?: StoryComment) {
    const comments = current ? [...pins, current] : pins;

    setDraft((previous) => appendStoryComments(previous, story, comments));
    setPins([]);
    props.onThread(threadId);
  }
  const failure = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined;
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col text-sm" aria-label={t.projects.story}>
      <CatalogBar className="flex-nowrap">
        <h2 className="truncate font-mono text-xs" title={story}>
          {story}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={AsyncResult.isInitial(result)}
          onClick={() => restart(revision + 1)}
        >
          <RefreshCw size={14} />
          {t.projects.rebuild}
        </Button>
      </CatalogBar>
      {failure ? (
        <p role="alert" className={statusVariants({ tone: "danger", place: "page" })}>
          {failure instanceof Error ? failure.message : t.projects.storyError}
        </p>
      ) : (
        <Preview
          key={revision}
          bundle={AsyncResult.isSuccess(result) ? result.value : undefined}
          threadId={threadId}
          story={story}
          pins={pins}
          setPins={setPins}
          toDraft={toDraft}
        />
      )}
    </section>
  );
}

function Preview({
  bundle,
  threadId,
  story,
  pins,
  setPins,
  toDraft,
}: Story & {
  bundle: (StoryBundle & Story & { canvas: HTMLCanvasElement }) | undefined;
  pins: readonly StoryComment[];
  setPins: (pins: readonly StoryComment[]) => void;
  toDraft: (current?: StoryComment) => void;
}) {
  const t = useMessages();
  const container = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const thumbnail = useAtomValue(storyThumbnail(threadId, story));

  const [session, setSession] = useState<SessionState>({ kind: "loading" });
  const [device, setDevice] = useState<Device>("Desktop");
  const [zoom, setZoom] = useState("Fit");
  const [overrides, setOverrides] = useState<readonly StoryControl[]>([]);
  const [controls, setControls] = useState<readonly StoryControl[]>([]);
  const [note, setNote] = useState("");
  const [hover, setHover] = useState<StoryNode>();
  const viewport = devices[device];
  const { width, height, icon: DeviceIcon } = viewport;
  const playing = session.kind === "play";
  const commenting = session.kind === "comment";
  const poster =
    session.kind === "loading" && device === "Desktop"
      ? AsyncResult.getOrElse(thumbnail, () => undefined)
      : undefined;
  const selection = commenting ? session.selection : undefined;
  const target = selection?.target;
  const highlight = hover ?? target;
  const current =
    selection && note.trim() ? { selection, viewport, controls, message: note.trim() } : undefined;

  useEffect(() => {
    if (!bundle || !container.current) return undefined;
    const view = bundle.canvas;
    container.current.append(view);
    ready.current = false;
    const abort = new AbortController();
    let player: Player | undefined;
    const fail = (message: string) => {
      if (!abort.signal.aborted) {
        ready.current = false;
        setSession({ kind: "error", message });
      }
    };
    async function start(element: HTMLCanvasElement, source: StoryBundle) {
      try {
        player = await mountStory(element, source, viewport, overrides, fail, abort.signal);
        if (abort.signal.aborted) player.dispose();
        else {
          ready.current = true;
          setControls(overrides.length ? overrides : player.controls);
          setSession({ kind: "play", player });
        }
      } catch (error) {
        fail(
          error instanceof Error ? error.message : registry.get(messagesAtom).projects.startError,
        );
      }
    }
    void start(view, bundle);
    return () => {
      abort.abort();
      player?.dispose();
      view.remove();
    };
  }, [bundle, viewport, overrides]);

  useEffect(() => {
    if (!bundle) return undefined;
    return () => {
      if (ready.current) keepSurface(bundle);
    };
  }, [bundle]);

  useEffect(() => {
    if (!bundle) return;
    bundle.canvas.setAttribute("aria-label", t.projects.storyPreview);
    bundle.canvas.setAttribute("data-ready", String(playing || commenting));
    bundle.canvas.setAttribute("tabindex", playing ? "0" : "-1");
  }, [bundle, playing, commenting, t]);

  function inspect() {
    if (!playing) return;
    const { player } = session;
    try {
      player.pause();
      setSession({ kind: "comment", player, nodes: player.scene() });
    } catch (error) {
      setSession({
        kind: "error",
        message: error instanceof Error ? error.message : t.projects.pauseError,
      });
    }
  }

  function play() {
    if (!commenting) return;
    if (current) setPins([...pins, current]);
    setHover(undefined);
    setNote("");
    session.player.play();
    setSession({ kind: "play", player: session.player });
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) * width) / box.width,
      y: ((event.clientY - box.top) * height) / box.height,
    };
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(254px,23vw,324px)] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,1fr)_auto]">
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-1 border-b border-line py-1.5 pr-3 pl-4.5 text-muted">
          <DeviceIcon size={15} />
          <Select<Device>
            label={t.projects.device}
            variant="ghost"
            value={device}
            disabled={commenting}
            items={(["Desktop", "Tablet", "Phone"] as const).map((name) => ({
              value: name,
              label:
                t.projects.devices[name] +
                " · " +
                devices[name].width +
                " × " +
                devices[name].height,
            }))}
            onValueChange={(next) => {
              if (device !== next) {
                setSession({ kind: "loading" });
                setOverrides(controls);
                setDevice(next);
              }
            }}
          />
          <Select
            label={t.projects.zoom}
            variant="ghost"
            value={zoom}
            items={["Fit", "50", "75", "100", "125", "150", "200"].map((value) => ({
              value,
              label: value === "Fit" ? t.projects.fit : t.projects.percent(Number(value)),
            }))}
            onValueChange={setZoom}
          />
          <div className="ml-auto flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={playing}
              onClick={play}
              disabled={!playing && !commenting}
            >
              <Play size={14} />
              {t.projects.play}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={commenting}
              onClick={inspect}
              disabled={!playing && !commenting}
            >
              <MessageSquarePlus size={14} />
              {t.projects.comment}
            </Button>
          </div>
        </div>
        <div className="bg-dots relative @container-size flex min-h-0 flex-1 overflow-auto bg-panel p-5.5">
          {session.kind === "loading" && (
            <Loading poster={poster !== undefined}>
              {bundle ? t.projects.startingPreview : t.projects.preparingStory}
            </Loading>
          )}
          {session.kind === "error" && (
            <p role="alert" className={statusVariants({ tone: "danger", place: "stage" })}>
              {session.message}
            </p>
          )}
          <div
            className={cn(
              "relative m-auto aspect-(--frame-aspect) w-(--frame-width) flex-none overflow-hidden rounded-xs shadow-md ring-1 ring-line",
              !playing && !commenting && !poster && "invisible",
            )}
            style={{
              "--frame-width":
                zoom === "Fit"
                  ? "min(100cqw, " + (100 * width) / height + "cqh)"
                  : (width * Number(zoom)) / 100 + "px",
              "--frame-aspect": width + "/" + height,
            }}
          >
            <div
              ref={container}
              hidden={!playing && !commenting}
              className="*:absolute *:inset-0 *:size-full *:touch-none"
            />
            {poster && <img alt="" src={poster} className="absolute inset-0 size-full" />}
            {commenting && (
              <div
                className="absolute inset-0 cursor-crosshair touch-none"
                onPointerMove={(event) => {
                  const { x, y } = point(event);
                  setHover(pick(session.nodes, x, y));
                }}
                onPointerLeave={() => setHover(undefined)}
                onPointerDown={(event) => {
                  const { x, y } = point(event);
                  const layers = hits(session.nodes, x, y);
                  const top = layers[0];
                  if (!top) return;
                  if (current) setPins([...pins, current]);
                  setNote("");
                  setHover(undefined);
                  setSession({
                    ...session,
                    selection: { id: crypto.randomUUID(), target: top, layers, x, y },
                  });
                }}
              >
                {highlight && (
                  <div
                    className="pointer-events-none absolute top-(--top) left-(--left) h-(--height) w-(--width) rotate-(--rotation) bg-ember/12 outline-2 outline-ember"
                    style={{
                      "--left": (100 * highlight.rect[0]) / width + "%",
                      "--top": (100 * highlight.rect[1]) / height + "%",
                      "--width": (100 * highlight.rect[2]) / width + "%",
                      "--height": (100 * highlight.rect[3]) / height + "%",
                      "--rotation": highlight.rotation + "deg",
                    }}
                  />
                )}
                {pins.map(
                  (pin, index) =>
                    pin.viewport === viewport &&
                    pin.controls === controls && (
                      <StoryPin
                        key={pin.selection.id}
                        className="pointer-events-none absolute top-(--top) left-(--left) -translate-x-1/2 -translate-y-full rounded-bl-none shadow-md"
                        style={{
                          "--left": (100 * pin.selection.x) / width + "%",
                          "--top": (100 * pin.selection.y) / height + "%",
                        }}
                      >
                        {(index + 1).toLocaleString(t.tag)}
                      </StoryPin>
                    ),
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <aside className="flex min-h-0 min-w-0 flex-col overflow-auto border-l border-line bg-canvas px-4 max-[760px]:max-h-[35vh] max-[760px]:border-t max-[760px]:border-l-0">
        {commenting ? (
          <InspectorSection
            title={
              <>
                <MousePointer2 size={15} className="text-muted" />
                {t.projects.selection}
              </>
            }
          >
            {selection && target ? (
              <>
                <Select
                  wide
                  label={t.projects.element}
                  value={String(target.id)}
                  items={selection.layers.map((layer) => ({
                    value: String(layer.id),
                    label: pathOf(layer),
                  }))}
                  onValueChange={(id) => {
                    const layer = selection.layers.find((item) => String(item.id) === id);
                    if (layer)
                      setSession({ ...session, selection: { ...selection, target: layer } });
                  }}
                />
                <div className="flex items-center justify-between gap-2 text-xs wrap-anywhere text-muted tabular-nums">
                  <strong>{target.class}</strong>
                  <span>
                    {Math.round(target.rect[2])} × {Math.round(target.rect[3])}
                  </span>
                </div>
                {target.props?.text && (
                  <InspectorText aria-label={t.projects.elementText}>
                    {target.props.text}
                  </InspectorText>
                )}
                <Textarea
                  className="min-h-20 w-full flex-none resize-y"
                  aria-label={t.projects.commentSelection}
                  placeholder={t.projects.change}
                  rows={3}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  disabled={!current}
                  onClick={() => {
                    if (current) {
                      setPins([...pins, current]);
                      setNote("");
                      setSession({ kind: "comment", player: session.player, nodes: session.nodes });
                    }
                  }}
                >
                  <Pin size={14} />
                  {t.projects.pinComment}
                </Button>
              </>
            ) : (
              <InspectorText>{t.projects.commentHint}</InspectorText>
            )}
          </InspectorSection>
        ) : (
          <InspectorSection
            title={
              <>
                <SlidersHorizontal size={15} className="text-muted" />
                {t.projects.controls}
              </>
            }
          >
            {controls.length === 0 && <InspectorText>{t.projects.noControls}</InspectorText>}
            {controls.map(({ path, value }, index) => {
              const label = path.join(" / ");
              function update(next: StoryControl["value"]) {
                if (next === value || session.kind !== "play") return;
                const control = { path, value: next };
                session.player.control(control);
                setControls(controls.with(index, control));
              }
              return (
                <label
                  className="flex items-center justify-between gap-2 wrap-anywhere"
                  key={JSON.stringify(path)}
                >
                  {label}
                  {typeof value === "boolean" ? (
                    <Checkbox
                      aria-label={label}
                      checked={value}
                      onChange={(event) => update(event.target.checked)}
                    />
                  ) : (
                    <Input
                      size="sm"
                      className="w-1/2 flex-none"
                      aria-label={label}
                      type={typeof value === "number" ? "number" : "text"}
                      defaultValue={value}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                      }}
                      onBlur={(event) => {
                        if (typeof value === "string") update(event.target.value);
                        else if (Number.isFinite(event.target.valueAsNumber))
                          update(event.target.valueAsNumber);
                        else event.target.value = String(value);
                      }}
                    />
                  )}
                </label>
              );
            })}
          </InspectorSection>
        )}
        {pins.length > 0 && (
          <InspectorSection
            title={
              <>
                {t.projects.comments} <Count>{pins.length.toLocaleString(t.tag)}</Count>
              </>
            }
          >
            {pins.map((pin, index) => (
              <div className="flex items-start gap-2" key={pin.selection.id}>
                <StoryPin>{(index + 1).toLocaleString(t.tag)}</StoryPin>
                <div className="min-w-0">
                  <strong className="wrap-anywhere">{pin.selection.target.name}</strong>
                  <InspectorText>{pin.message}</InspectorText>
                </div>
                <IconButton
                  className="-mt-1 ml-auto"
                  aria-label={t.projects.removeComment((index + 1).toLocaleString(t.tag))}
                  onClick={() => setPins(pins.filter((item) => item !== pin))}
                >
                  <X size={14} />
                </IconButton>
              </div>
            ))}
          </InspectorSection>
        )}
        {(commenting || pins.length > 0) && (
          <footer className="sticky bottom-0 mt-auto bg-canvas pt-3 pb-4">
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={!pins.length && !current}
              onClick={() => toDraft(current)}
            >
              {t.projects.addToDraft}
            </Button>
          </footer>
        )}
      </aside>
    </div>
  );
}
