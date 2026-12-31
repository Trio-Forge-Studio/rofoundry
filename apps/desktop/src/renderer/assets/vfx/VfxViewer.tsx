import { useStudioLight } from "../StudioAxes.tsx";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { exampleVfx, type ThreadId, type Vfx, type VfxEntry } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { AlertTriangle, Eye, EyeOff, FileCode, LoaderCircle, Sparkles } from "../../icons.tsx";
import { useEffect, useMemo, useState } from "react";
import { runtime, Session } from "../../atoms.ts";
import { useMessages } from "../../i18n/runtime.ts";
import { VfxStage } from "./VfxStage.tsx";
import { AssetThumbnail } from "../AssetThumbnail.tsx";
import { Pressable } from "../../ui/button.tsx";
import { cn } from "../../ui/cn.ts";

type File = {
  file: string;
  effect?: Vfx | undefined;
  fingerprint?: string | undefined;
  error?: string | undefined;
};

const noWorktree = Atom.make(AsyncResult.success<readonly VfxEntry[]>([]));
const allVisible: ReadonlySet<string> = new Set();

const listItem =
  "flex w-full items-center gap-2.5 rounded-md border border-transparent px-2 py-1.5 text-start text-xs leading-normal text-panel-muted";

function ItemText({
  name,
  title,
  detail,
  muted = false,
}: {
  name: string;
  title: string;
  detail?: string | undefined;
  muted?: boolean;
}) {
  return (
    <span className="min-w-0 flex-1">
      <strong
        className={cn("block truncate font-medium", muted ? "text-panel-muted" : "text-panel-ink")}
        title={title}
      >
        {name}
      </strong>
      {detail !== undefined && (
        <small className="mt-px block truncate text-2xs leading-normal">{detail}</small>
      )}
    </span>
  );
}

function updateFiles(previous: readonly File[], entries: readonly VfxEntry[]): readonly File[] {
  const known = new Map(previous.map((file) => [file.file, file]));
  return entries.map((entry) => {
    const cached = known.get(entry.file);
    if ("error" in entry) {
      return {
        file: entry.file,
        effect: cached?.effect,
        fingerprint: cached?.fingerprint,
        error: entry.error,
      };
    }
    const fingerprint = JSON.stringify(entry.effect);
    return {
      file: entry.file,
      effect: cached?.fingerprint === fingerprint ? cached.effect : entry.effect,
      fingerprint,
    };
  });
}

export default function VfxViewer({
  threadId,
  initialFile,
}: {
  threadId: ThreadId | undefined;
  initialFile?: string | undefined;
}) {
  const t = useMessages();
  const source = useMemo(
    () =>
      threadId
        ? runtime.atom(Session.use(({ client }) => client.listVfx({ threadId })))
        : noWorktree,
    [threadId],
  );
  const result = useAtomValue(source);
  const refresh = useAtomRefresh(source);
  const entries = AsyncResult.getOrElse(result, () => null);
  const [snapshot, setSnapshot] = useState<{
    entries: readonly VfxEntry[] | null;
    files: readonly File[];
  }>({ entries: null, files: [] });
  const [selected, setSelected] = useState(initialFile);
  const [layerVisibility, setLayerVisibility] = useState<{
    file: string;
    hidden: ReadonlySet<string>;
  }>();
  const [light, setLight] = useStudioLight();
  const files =
    entries && entries !== snapshot.entries ? updateFiles(snapshot.files, entries) : snapshot.files;
  if (entries && entries !== snapshot.entries) setSnapshot({ entries, files });
  const busy = AsyncResult.isInitial(result);
  const failure = AsyncResult.isFailure(result) ? Cause.squash(result.cause) : null;
  const error =
    failure instanceof Error ? failure.message : failure !== null ? t.assets.vfx.loadFailed : "";

  useEffect(() => {
    if (!threadId || result.waiting) return undefined;
    let timer = 0;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(refresh, 2_500);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [threadId, refresh, result]);

  if (busy) {
    return (
      <p
        className="flex flex-1 items-center justify-center gap-2 text-xs wrap-anywhere text-panel-muted"
        role="status"
      >
        <LoaderCircle size={16} className="animate-spin" /> {t.assets.vfx.loading}
      </p>
    );
  }

  const active =
    files.find((file) => file.file === selected && file.effect) ??
    files.find((file) => file.effect && !file.error) ??
    files.find((file) => file.effect);
  if (active?.file !== selected) setSelected(active?.file);
  const effect = active?.effect ?? (files.length === 0 && !error ? exampleVfx : undefined);
  const viewKey = active?.file ?? "example";
  const hidden = layerVisibility?.file === viewKey ? layerVisibility.hidden : allVisible;

  return (
    <div className="@container min-h-0 flex-1 overflow-auto pb-0.5">
      <div className="grid h-full min-h-[330px] grid-cols-[minmax(0,1fr)_clamp(176px,25cqi,274px)] gap-(--gap) @max-[575px]:h-auto @max-[575px]:grid-cols-[minmax(0,1fr)]">
        {effect ? (
          <VfxStage
            key={viewKey}
            effect={effect}
            source={active ? "vfx/" + active.file : t.assets.vfx.example}
            stale={Boolean(active?.error || error)}
            hidden={hidden}
            light={light}
            onLight={setLight}
            viewport="min-h-[210px] @max-[575px]:min-h-[clamp(210px,53cqi,360px)]"
          />
        ) : (
          <div className="grid min-w-0 place-content-center justify-items-center gap-3 rounded-2xl border border-edge bg-panel p-6 text-center text-sm text-panel-muted shadow-lift">
            <Sparkles size={30} />
            <p>{t.assets.empty.vfx}</p>
          </div>
        )}
        <aside className="min-w-0 overflow-auto rounded-2xl border border-edge bg-panel text-panel-ink shadow-lift">
          <section className="p-3" aria-label={t.assets.vfx.effects}>
            <h3 className="mx-0.5 mb-2 text-sm font-bold">{t.assets.vfx.effects}</h3>
            {error && (
              <p
                className="px-2 pb-1 text-xs leading-normal wrap-anywhere text-warning"
                role="alert"
              >
                {error}
              </p>
            )}
            {files.length ? (
              <ul className="grid gap-0.75">
                {files.map((file) => {
                  const label = (
                    <>
                      {file.error ? (
                        <AlertTriangle size={16} className="text-warning" />
                      ) : (
                        file.effect && (
                          <AssetThumbnail
                            className="aspect-4/3 w-[48px] flex-none overflow-hidden rounded-xs bg-panel"
                            effect={file.effect}
                            fallback={<FileCode size={16} />}
                          />
                        )
                      )}
                      <ItemText
                        name={file.effect?.name ?? file.file}
                        title={file.effect?.name ?? file.file}
                        detail={file.effect && file.file}
                      />
                    </>
                  );
                  return (
                    <li key={file.file}>
                      {file.effect ? (
                        <Pressable
                          type="button"
                          className={cn(
                            listItem,
                            "hover:bg-raised aria-pressed:border-ember/30 aria-pressed:bg-ember/10",
                          )}
                          aria-pressed={file.file === active?.file}
                          onClick={() => setSelected(file.file)}
                        >
                          {label}
                        </Pressable>
                      ) : (
                        <div className={listItem}>{label}</div>
                      )}
                      {file.error && (
                        <p
                          className="px-2 pb-1 text-xs leading-normal wrap-anywhere text-warning"
                          role="alert"
                        >
                          {file.error}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              !error && (
                <p className="px-0.5 pb-1 text-xs leading-normal wrap-anywhere text-panel-muted">
                  {threadId ? t.assets.vfx.emptyWorktree : t.assets.vfx.noWorktree}
                </p>
              )
            )}
          </section>
          {effect && (
            <section className="border-t border-edge p-3" aria-label={t.assets.vfx.layers}>
              <h3 className="mx-0.5 mb-2 text-sm font-bold">{t.assets.vfx.layers}</h3>
              <ul className="grid gap-0.75">
                {effect.layers.map((layer) => {
                  const visible = !hidden.has(layer.name);
                  return (
                    <li key={layer.name}>
                      <Pressable
                        type="button"
                        aria-label={t.assets.vfx.visible(layer.name)}
                        aria-pressed={visible}
                        className={cn(listItem, "hover:bg-raised")}
                        onClick={() => {
                          const next = new Set(hidden);
                          if (visible) next.add(layer.name);
                          else next.delete(layer.name);
                          setLayerVisibility({ file: viewKey, hidden: next });
                        }}
                      >
                        <span
                          className="size-3.5 flex-none rounded-full border border-panel-ink/24 bg-(image:--swatch)"
                          style={{
                            "--swatch":
                              "linear-gradient(135deg," +
                              layer.color
                                .map(([time, color]) => color + " " + time * 100 + "%")
                                .join(",") +
                              ")",
                          }}
                        />
                        <ItemText
                          name={layer.name}
                          title={layer.name}
                          detail={t.assets.vfx.kinds[layer.kind]}
                          muted={!visible}
                        />
                        {visible ? <Eye size={16} /> : <EyeOff size={16} />}
                      </Pressable>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
