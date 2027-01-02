import type { ArtEntry, ThreadId } from "@rofoundry/contracts";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CircleCheck, PanelRight } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { message } from "../Review.tsx";
import type { AssetsApi } from "../useAssets.ts";
import { cn } from "../../ui/cn.ts";
import { openGlb } from "./glb.ts";
import { Parts, Request } from "./Inspector.tsx";
import { Motions } from "./Motions.tsx";
import type { Stage } from "./stage.ts";
import { StageNotice } from "./StageNotice.tsx";
import { StageView, Tool, ToolGroup } from "./StageView.tsx";
import { isMannequin, motionKind, shortName, type Subject } from "./subjects.ts";
import { Transport } from "./Transport.tsx";
import { usePlayback, useStage } from "./useStage.ts";

/** A clip that the person chose, or null for the rest pose. Without a choice the model idles. */
type Choice = { on: string; clip: string | null };
type Focus = { on: string; hidden: ReadonlySet<string>; part?: string | undefined };
const nothing: ReadonlySet<string> = new Set();

export default function ModelViewer({
  threadId,
  subject,
  initialFile,
  listError,
  refresh,
  api,
  ask,
  onThread,
}: {
  threadId: ThreadId;
  subject: Subject;
  /** The file that was opened. A clip plays at once. */
  initialFile: string;
  /** Why the worktree could not be read again. */
  listError: string;
  refresh: () => void;
  api: Pick<AssetsApi, "artPreview" | "commentArt">;
  /** `file` is the model or the clip of this thread that the prompt needs. */
  ask: (text: string, file?: string) => void;
  onThread: (id: ThreadId) => void;
}) {
  const t = useMessages();
  const a = t.art;
  const on = JSON.stringify([threadId, subject.id]);
  const [choice, setChoice] = useState<Choice>();
  const wanted = choice?.on === on ? choice.clip : initialFile;
  const chosen = subject.clips.find((clip) => clip.file === wanted);
  const clip =
    chosen ??
    (wanted === null ? undefined : subject.clips.find((entry) => motionKind(entry) !== "action"));
  const choose = (next: string | null) => setChoice({ on, clip: next });

  const preview = ({ file, sha256 }: Subject["body"], signal: AbortSignal) =>
    api.artPreview({ threadId, file, sha256 }, signal);
  const control = useStage({
    key: JSON.stringify([threadId, subject.id, subject.body.sha256]),
    id: on,
    name: subject.name,
    ...(subject.joints ? { joints: subject.joints } : {}),
    load: (signal) => preview(subject.body, signal),
  });
  const { stage, current } = control;

  // Clips load once per model. The chosen one goes first, so that the others never delay it.
  const [clipFailed, setClipFailed] = useState<{ sha256: string; cause: unknown }>();
  const last = useRef<string | undefined>(undefined);
  async function load(target: Stage, entry: ArtEntry, signal: AbortSignal) {
    if (target.has(entry.sha256)) return;
    const gltf = await openGlb(await preview(entry, signal));
    signal.throwIfAborted();
    target.add(entry.sha256, gltf, entry.loop);
  }
  const perform = useEffectEvent(
    async (target: Stage, id: string | undefined, ids: readonly string[], signal: AbortSignal) => {
      const find = (sha256: string) => subject.clips.find((entry) => entry.sha256 === sha256);
      const next = id === undefined ? undefined : find(id);
      const name = next && JSON.stringify([current?.id, next.file]);
      try {
        if (next) await load(target, next, signal);
        if (signal.aborted) return;
        // A new revision of the same clip continues where the last one was.
        target.play(id, name !== undefined && name === last.current);
        last.current = name;
        setClipFailed(undefined);
      } catch (cause) {
        if (!signal.aborted && next) setClipFailed({ sha256: next.sha256, cause });
      }
      // One at a time keeps the stage smooth.
      await ids.reduce(async (before, other) => {
        await before;
        const entry = signal.aborted ? undefined : find(other);
        if (entry) await load(target, entry, signal).catch(() => undefined);
      }, Promise.resolve());
    },
  );
  const clipId = clip?.sha256;
  const clipIds = subject.clips.map((entry) => entry.sha256).join();
  useEffect(() => {
    if (!stage || !current) return undefined;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted)
        void perform(stage, clipId, clipIds.split(","), controller.signal);
    });
    return () => controller.abort();
  }, [stage, current, clipId, clipIds]);

  const [focus, setFocus] = useState<Focus>();
  const { hidden, part: selected }: Focus = focus?.on === on ? focus : { on, hidden: nothing };
  const [hovered, setHovered] = useState<string>();
  const parts = (control.shown?.parts ?? []).toSorted((one, two) => two.triangles - one.triangles);
  const part = parts.some(({ name }) => name === selected) ? selected : undefined;
  const pointed = hovered ?? part;
  const lit = pointed !== undefined && hidden.has(pointed) ? undefined : pointed;
  useEffect(() => {
    if (current) stage?.hide(hidden);
  }, [stage, current, hidden]);
  useEffect(() => {
    if (current) stage?.mark(lit);
  }, [stage, current, lit]);

  // A pause points at a moment. A clip that ended or still plays is only a clip.
  const paused = usePlayback(stage, (state) =>
    state.clip === undefined || state.playing || state.time === 0 || state.time >= state.duration
      ? undefined
      : state.time,
  );
  const [detached, setDetached] = useState<string>();
  const seconds = (value: number) =>
    t.assets.vfx.seconds(value.toLocaleString(t.tag, { maximumFractionDigits: 2 }));
  const moment = JSON.stringify([on, clip?.file, paused]);
  const attached =
    clip && (chosen || paused !== undefined) && detached !== moment ? clip : undefined;
  const target = subject.model ?? clip;

  async function send(text: string) {
    if (!target) return;
    const at = paused === undefined ? "" : ` at ${paused.toFixed(2)} s`;
    const context = [
      ...(attached ? [`Animation: art/${attached.file}${at}`] : []),
      ...(part ? [`Part: ${part}`] : []),
    ];
    await api.commentArt(threadId, target.file, [...context, text].join("\n"));
  }

  const root = useRef<HTMLDivElement>(null);
  const inspector = useRef<HTMLElement>(null);
  const [panel, setPanel] = useState<boolean>();
  const pressed = useEffectEvent((event: KeyboardEvent) => {
    const at = event.target instanceof Element ? event.target : undefined;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    // Another project can stay mounted behind this one.
    if (!root.current?.offsetParent) return;
    if (at?.closest("input:not([type=range]), textarea, select, [contenteditable]")) return;
    if (document.querySelector('[role="dialog"], [data-slot="select-content"]')) return;
    if (event.key === " ") {
      // The space bar still presses a button, except the motion that is already on stage.
      if (at?.closest('button:not([data-motion][aria-pressed="true"]), a, summary')) return;
      stage?.toggle();
    } else {
      const next = /^[1-9]$/.test(event.key) ? subject.clips[Number(event.key) - 1] : undefined;
      if (!next) return;
      choose(next.file);
    }
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => pressed(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const broken = clip && clipFailed?.sha256 === clip.sha256 ? clipFailed : undefined;
  const roblox = target?.roblox;
  const measured = current?.size
    .map((value) => value.toLocaleString(t.tag, { maximumFractionDigits: 1 }))
    .join(" × ");
  return (
    <div
      className="relative flex min-h-0 flex-1 gap-(--gap) text-sm leading-normal @container/viewer"
      ref={root}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-(--gap)">
        <StageView
          control={control}
          name={subject.name}
          onPick={(name) => setFocus({ on, hidden, part: name })}
          onHover={setHovered}
          comparison={
            !isMannequin(subject.id)
              ? () => preview({ file: "R15", sha256: "" }, new AbortController().signal)
              : undefined
          }
          notice={
            listError ? (
              <StageNotice
                title={a.loadFailed}
                details={listError}
                action={{ label: t.assets.retry, run: refresh }}
              />
            ) : broken && clip ? (
              <StageNotice
                title={a.clipFailed(clip.name)}
                details={message(broken.cause, a.previewFailed)}
              />
            ) : undefined
          }
          tools={
            <ToolGroup label={a.panel}>
              <Tool
                Icon={PanelRight}
                label={a.panel}
                // Narrow windows hide the panel until someone asks for it.
                onClick={() => setPanel(!inspector.current?.offsetParent)}
              />
            </ToolGroup>
          }
        >
          <header className="pointer-events-none absolute top-3.5 left-4.5 max-w-[calc(100%-90px)] text-xs leading-normal tabular-nums">
            <h2 className="truncate text-xl font-bold" title={subject.name}>
              {subject.name}
            </h2>
            {current && measured && (
              <p className="opacity-78">
                {a.facts(current.triangles.toLocaleString(t.tag), measured)}
              </p>
            )}
            {target && (
              <p
                data-slot="status"
                className="pointer-events-auto mt-2 inline-flex items-center gap-1.5 rounded-full bg-current/13 px-2.5 py-0.5 font-semibold opacity-90"
                title={roblox?.id}
              >
                {roblox?.current && <CircleCheck size={13} />}
                {roblox ? (roblox.current ? a.status.current : a.status.changed) : a.status.new}
              </p>
            )}
          </header>
        </StageView>
        {subject.rig !== "Static" && (
          <div className="grid gap-3 rounded-2xl border border-line bg-panel px-3.5 pt-3 pb-3.5 text-panel-ink shadow-lift">
            <Motions
              subject={subject}
              clip={clip}
              onPlay={(next) => {
                // The clip that is already on stage starts again.
                if (next && next === clip) stage?.play(next.sha256);
                choose(next?.file ?? null);
              }}
              ask={ask}
            />
            <Transport stage={stage} markers={clip?.markers} />
          </div>
        )}
      </div>
      <aside
        className={cn(
          "flex min-h-0 w-[286px] flex-none flex-col gap-4 rounded-2xl border border-line bg-panel pt-3.5 pl-3.5 text-panel-ink shadow-lift empty:hidden @max-[680px]/viewer:absolute @max-[680px]/viewer:top-2.5 @max-[680px]/viewer:right-[62px] @max-[680px]/viewer:bottom-2.5 @max-[680px]/viewer:z-2 @max-[680px]/viewer:shadow-2xl",
          panel === false && "hidden",
          panel === undefined && "@max-[770px]/viewer:hidden",
        )}
        ref={inspector}
        aria-label={a.panel}
      >
        {target && (
          <Request
            key={on}
            part={subject.model ? part : undefined}
            moment={
              attached &&
              shortName(attached.name, subject.name) +
                (paused === undefined ? "" : " · " + seconds(paused))
            }
            onDetachPart={() => setFocus({ on, hidden })}
            onDetachMoment={() => setDetached(moment)}
            send={send}
            onOpen={() => onThread(threadId)}
          />
        )}
        {parts.length > 1 && (
          <Parts
            parts={parts}
            hidden={hidden}
            selected={part}
            hovered={hovered}
            onSelect={(name) => setFocus({ on, hidden, part: name })}
            onHover={setHovered}
            onHide={(next) => setFocus({ on, hidden: next, part })}
          />
        )}
      </aside>
    </div>
  );
}
