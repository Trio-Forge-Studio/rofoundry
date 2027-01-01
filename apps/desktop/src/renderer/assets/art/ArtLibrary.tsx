import { useAtomRefresh } from "@effect/atom-react";
import { isArtProblem, type ArtEntry, type ArtRow, type ThreadId } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { runtime, Session } from "../../atoms.ts";
import { CircleCheck, PanelRight } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { message } from "../Review.tsx";
import type { AssetsApi } from "../useAssets.ts";
import { openGlb } from "./glb.ts";
import { Parts, Request } from "./Inspector.tsx";
import { ModelList } from "./ModelList.tsx";
import { Motions } from "./Motions.tsx";
import type { Stage } from "./stage.ts";
import { StageNotice, StageView } from "./StageView.tsx";
import { isMannequin, listSubjects, motionKind, shortName, type Subject } from "./subjects.ts";
import { Transport } from "./Transport.tsx";
import { usePlayback, useStage } from "./useStage.ts";
import { usePolledResult } from "./usePolledResult.ts";

const list = Atom.family((threadId: ThreadId | undefined) =>
  threadId
    ? runtime.atom(Session.use(({ client }) => client.listArt({ threadId })))
    : Atom.make(AsyncResult.success<readonly ArtRow[]>([])),
);
/** A clip that the person chose, or null for the rest pose. Without a choice the model idles. */
type Choice = { subject?: string; clip?: string | null };
type Focus = { on: string; hidden: ReadonlySet<string>; part?: string | undefined };
const nothing: ReadonlySet<string> = new Set();

export default function ArtLibrary({
  threadId,
  initialFile,
  api,
  ask,
  onThread,
}: {
  threadId: ThreadId | undefined;
  /** A model or a clip that was just imported. */
  initialFile?: string | undefined;
  api: Pick<AssetsApi, "artPreview" | "commentArt">;
  /** `file` is the model or the clip of this thread that the prompt needs. */
  ask: (text: string, file?: string) => void;
  onThread: (id: ThreadId) => void;
}) {
  const t = useMessages();
  const a = t.art;
  const source = list(threadId);
  const result = usePolledResult(source, threadId !== undefined);
  const refresh = useAtomRefresh(source);
  const loading = AsyncResult.isInitial(result);
  const listed: readonly ArtRow[] = AsyncResult.getOrElse(result, () => []);
  const entries = listed.filter((row): row is ArtEntry => !isArtProblem(row));
  const { own, presets } = listSubjects(entries);
  const subjects = [...own, ...presets];

  const scope = threadId ?? "";
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const imported = entries.find((entry) => entry.file === initialFile);
  const choice: Choice =
    choices[scope] ?? (imported?.kind === "animation" ? { clip: imported.file } : {});
  const holder = subjects.find(
    ({ id, clips }) => id === initialFile || clips.some((clip) => clip.file === initialFile),
  );
  const subject: Subject | undefined = loading
    ? undefined
    : (subjects.find(({ id }) => id === choice.subject) ??
      (choice.subject === undefined ? holder : undefined) ??
      subjects[0]);
  const chosen = subject?.clips.find((clip) => clip.file === choice.clip);
  const clip =
    chosen ??
    (choice.clip === null
      ? undefined
      : subject?.clips.find((entry) => motionKind(entry) !== "action"));
  const choose = (next: Choice) => setChoices((all) => ({ ...all, [scope]: next }));

  const preview = ({ file, sha256 }: Subject["body"], signal: AbortSignal) =>
    api.artPreview({ threadId: threadId!, file, sha256 }, signal);
  const control = useStage(
    threadId && subject
      ? {
          key: JSON.stringify([threadId, subject.id, subject.body.sha256]),
          id: JSON.stringify([threadId, subject.id]),
          name: subject.name,
          ...(subject.joints ? { joints: subject.joints } : {}),
          load: (signal) => preview(subject.body, signal),
        }
      : undefined,
  );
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
      const find = (sha256: string) => subject?.clips.find((entry) => entry.sha256 === sha256);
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
  const clipIds = subject?.clips.map((entry) => entry.sha256).join() ?? "";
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
  const on = JSON.stringify([scope, subject?.id]);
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
  const target = subject?.model ?? clip;

  async function send(text: string) {
    if (!threadId || !target) return;
    const at = paused === undefined ? "" : ` at ${paused.toFixed(2)} s`;
    const context = [
      ...(attached ? [`Animation: art/${attached.file}${at}`] : []),
      ...(part ? [`Part: ${part}`] : []),
    ];
    await api.commentArt(threadId, target.file, [...context, text].join("\n"));
  }

  const root = useRef<HTMLDivElement>(null);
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
      if (at?.closest('button:not(.art-motion[aria-pressed="true"]), a, summary')) return;
      stage?.toggle();
    } else {
      const next = /^[1-9]$/.test(event.key) ? subject?.clips[Number(event.key) - 1] : undefined;
      if (!next || !subject) return;
      choose({ subject: subject.id, clip: next.file });
    }
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => pressed(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const listError = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined;
  const broken = clip && clipFailed?.sha256 === clip.sha256 ? clipFailed : undefined;
  const roblox = target?.roblox;
  const measured = current?.size
    .map((value) => value.toLocaleString(t.tag, { maximumFractionDigits: 1 }))
    .join(" × ");
  return (
    <div className="art-library" ref={root} data-panel={panel}>
      <ModelList
        own={own}
        presets={presets}
        selected={subject?.id}
        unreadable={listed.filter(isArtProblem)}
        empty={loading || listError ? undefined : threadId ? a.empty : a.noWorktree}
        load={threadId ? (item, signal) => preview(item.body, signal) : undefined}
        onSelect={(id) => {
          if (id !== subject?.id) choose({ subject: id });
        }}
        onCreate={() => ask(a.createModel)}
      />
      <div className="art-center">
        <StageView
          control={control}
          name={subject?.name ?? a.preview}
          onPick={(name) => setFocus({ on, hidden, part: name })}
          onHover={setHovered}
          comparison={
            subject && !isMannequin(subject.id)
              ? () => preview({ file: "R15", sha256: "" }, new AbortController().signal)
              : undefined
          }
          notice={
            listError ? (
              <StageNotice
                title={a.loadFailed}
                details={message(listError, a.loadFailed)}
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
            <div role="group" aria-label={a.panel}>
              <button
                type="button"
                title={a.panel}
                aria-label={a.panel}
                onClick={() => {
                  // Narrow windows hide the panel until someone asks for it.
                  const inspector = root.current?.querySelector<HTMLElement>(".art-inspector");
                  setPanel(!inspector?.offsetParent);
                }}
              >
                <PanelRight size={17} />
              </button>
            </div>
          }
        >
          {subject && (
            <header className="art-title">
              <h2 title={subject.name}>{subject.name}</h2>
              {current && measured && (
                <p>{a.facts(current.triangles.toLocaleString(t.tag), measured)}</p>
              )}
              {target && (
                <p className="art-status" title={roblox?.id}>
                  {roblox?.current && <CircleCheck size={13} />}
                  {roblox ? (roblox.current ? a.status.current : a.status.changed) : a.status.new}
                </p>
              )}
            </header>
          )}
        </StageView>
        {subject && subject.rig !== "Static" && (
          <div className="art-dock">
            <Motions
              subject={subject}
              clip={clip}
              onPlay={(next) => {
                // The clip that is already on stage starts again.
                if (next && next === clip) stage?.play(next.sha256);
                choose({ subject: subject.id, clip: next?.file ?? null });
              }}
              ask={ask}
            />
            <Transport stage={stage} markers={clip?.markers} />
          </div>
        )}
      </div>
      <aside className="art-inspector" aria-label={a.panel}>
        {subject && target && threadId && (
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
