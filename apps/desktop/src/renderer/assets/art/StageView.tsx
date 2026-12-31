import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  Bone,
  Camera,
  Clapperboard,
  House,
  LoaderCircle,
  Minus,
  Moon,
  Plus,
  Sun,
  UserRound,
  type InterfaceIcon,
} from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { message } from "../Review.tsx";
import { useStudioLight } from "../StudioAxes.tsx";
import { Button, IconButton } from "../../ui/button.tsx";
import { cn } from "../../ui/cn.ts";
import { openGlb } from "./glb.ts";
import { usePlayback, type StageControl } from "./useStage.ts";

export function Tool({
  Icon,
  label,
  onClick,
  pressed,
  busy,
}: {
  Icon: InterfaceIcon;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  busy?: boolean;
}) {
  return (
    <IconButton
      type="button"
      tone="tool"
      size="lg"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={busy}
      onClick={onClick}
    >
      {busy ? <LoaderCircle className="animate-spin" size={17} /> : <Icon size={17} />}
    </IconButton>
  );
}

export function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="pointer-events-auto grid gap-0.5 rounded-xl border border-line bg-panel p-0.75 text-panel-ink shadow-lift"
    >
      {children}
    </div>
  );
}

/** A short card over the stage. It never opens a dialog and never covers the model. */
export function StageNotice({
  title,
  details,
  action,
}: {
  title: string;
  details?: string | undefined;
  action?: { label: string; run: () => void } | undefined;
}) {
  const t = useMessages();
  return (
    <div
      className="pointer-events-auto flex max-w-[440px] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-panel py-2.5 pr-2.5 pl-3.5 text-panel-ink shadow-lift"
      role="alert"
    >
      <strong className="flex-1 font-semibold">{title}</strong>
      {action && (
        <Button type="button" onClick={action.run}>
          {action.label}
        </Button>
      )}
      {details && (
        <details className="basis-full text-xs leading-normal wrap-anywhere text-panel-muted">
          <summary>{t.workspace.errorDetails}</summary>
          {details}
        </details>
      )}
    </div>
  );
}

export function StageView({
  control,
  name,
  notice,
  comparison,
  onPick,
  onHover,
  tools,
  children,
  className,
}: {
  control: StageControl;
  name: string;
  /** Replaces the messages of the stage itself. */
  notice?: ReactNode;
  /** Loads the character that the size button shows. */
  comparison?: (() => Promise<string>) | undefined;
  onPick?: ((part: string | undefined) => void) | undefined;
  onHover?: ((part: string | undefined) => void) | undefined;
  tools?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const t = useMessages();
  const a = t.art;
  const { stage, shown, pending, lost, failure } = control;
  const [light, setLight] = useStudioLight();
  const [bones, setBones] = useState(false);
  const [compared, setCompared] = useState(false);
  const [filming, setFilming] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const duration = usePlayback(stage, (state) => state.duration);
  const press = useRef<{ x: number; y: number } | undefined>(undefined);
  const hover = useRef(0);
  const film = useRef<AbortController | undefined>(undefined);
  useEffect(() => stage?.look(light), [stage, light]);
  useEffect(() => stage?.bones(bones), [stage, bones]);
  useEffect(
    () => () => {
      window.clearTimeout(hover.current);
      film.current?.abort();
    },
    [],
  );
  const loadComparison = useEffectEvent(() => comparison?.());
  useEffect(() => {
    if (!stage || !compared) return undefined;
    let live = true;
    void (async () => {
      const data = await loadComparison()?.catch(() => undefined);
      const character = data && (await openGlb(data).catch(() => undefined));
      if (live && character) stage.compare(character);
      else if (live) setCompared(false);
    })();
    return () => {
      live = false;
      stage.compare(undefined);
    };
  }, [stage, compared]);

  async function save(extension: string, make: () => Promise<Blob | null> | undefined) {
    setExportFailed(false);
    const blob = await Promise.resolve(make()).catch(() => undefined);
    if (film.current?.signal.aborted) return;
    if (!blob) {
      setExportFailed(true);
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name.replace(/[^\p{L}\p{N} -]/gu, "_") + extension;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function saveVideo() {
    const controller = new AbortController();
    film.current = controller;
    setFilming(true);
    await save(".webm", () => stage?.video(controller.signal));
    setFilming(false);
    film.current = undefined;
  }

  const step = Math.PI / 12;
  return (
    <section
      className={cn(
        "stage-backdrop relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-line text-stage-ink",
        className,
      )}
      data-light={light}
      aria-label={a.preview}
      aria-busy={pending}
    >
      <canvas
        key={control.graphics}
        // The scene paints its marks with the color of the canvas.
        className="absolute inset-0 size-full cursor-grab text-action -outline-offset-3 active:cursor-grabbing"
        ref={control.attach}
        tabIndex={shown ? 0 : -1}
        aria-label={t.assets.rotateKeys(shown?.name ?? name)}
        onPointerDown={(event) => {
          press.current = { x: event.clientX, y: event.clientY };
          window.clearTimeout(hover.current);
        }}
        onPointerUp={(event) => {
          const start = press.current;
          press.current = undefined;
          // A drag turns the model. Only a still click chooses a part.
          if (!start || event.button !== 0) return;
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4)
            onPick?.(stage?.partAt(event.clientX, event.clientY));
        }}
        onPointerMove={({ clientX, clientY }) => {
          if (!onHover || press.current) return;
          window.clearTimeout(hover.current);
          hover.current = window.setTimeout(() => onHover(stage?.partAt(clientX, clientY)), 45);
        }}
        onPointerLeave={() => {
          window.clearTimeout(hover.current);
          onHover?.(undefined);
        }}
        onKeyDown={(event) => {
          if (!stage || event.altKey || event.ctrlKey || event.metaKey) return;
          if (event.key === "ArrowLeft") stage.turn(step, 0);
          else if (event.key === "ArrowRight") stage.turn(-step, 0);
          else if (event.key === "ArrowUp") stage.turn(0, step);
          else if (event.key === "ArrowDown") stage.turn(0, -step);
          else if (event.key === "+" || event.key === "=") stage.zoom(0.8);
          else if (event.key === "-") stage.zoom(1.25);
          else if (event.key === "Home") stage.home();
          else return;
          event.preventDefault();
        }}
      />
      {children}
      {shown && (
        // On a low stage, a second column opens on the left.
        <div className="pointer-events-none absolute top-3 right-3 flex max-h-[calc(100%-24px)] flex-col flex-wrap-reverse content-start gap-2">
          {tools}
          <ToolGroup label={t.assets.camera}>
            <Tool Icon={Plus} label={t.assets.zoomIn} onClick={() => stage?.zoom(0.75)} />
            <Tool Icon={Minus} label={t.assets.zoomOut} onClick={() => stage?.zoom(1.33)} />
            <Tool Icon={House} label={t.assets.reset} onClick={() => stage?.home()} />
          </ToolGroup>
          <ToolGroup label={a.display}>
            <Tool
              Icon={light ? Moon : Sun}
              label={light ? t.assets.vfx.dark : t.assets.vfx.light}
              onClick={() => setLight(!light)}
            />
            {shown.hasBones && (
              <Tool Icon={Bone} label={a.bones} pressed={bones} onClick={() => setBones(!bones)} />
            )}
            {comparison && (
              <Tool
                Icon={UserRound}
                label={a.compare}
                pressed={compared}
                onClick={() => setCompared(!compared)}
              />
            )}
          </ToolGroup>
          <ToolGroup label={a.exports}>
            <Tool
              Icon={Camera}
              label={a.savePicture}
              onClick={() => void save(".png", () => stage?.photo())}
            />
            {duration > 0 && duration <= 60 && (
              <Tool
                Icon={Clapperboard}
                label={filming ? a.recording : a.saveVideo}
                busy={filming}
                onClick={() => void saveVideo()}
              />
            )}
          </ToolGroup>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-3.5 grid justify-items-center gap-2 px-3.5">
        {notice ??
          (lost ? (
            <StageNotice title={a.webgl} action={{ label: t.assets.retry, run: control.retry }} />
          ) : failure ? (
            <StageNotice
              title={a.previewFailed}
              details={message(failure.cause, a.previewFailed)}
              action={{ label: t.assets.retry, run: control.retry }}
            />
          ) : (
            exportFailed && (
              <StageNotice
                title={a.exportFailed}
                action={{ label: t.workspace.dismiss, run: () => setExportFailed(false) }}
              />
            )
          ))}
        {pending && (
          <p
            className="flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1.5 text-xs text-panel-ink shadow-lift"
            role="status"
          >
            <LoaderCircle size={14} className="animate-spin" /> {a.preparing}
          </p>
        )}
      </div>
    </section>
  );
}
