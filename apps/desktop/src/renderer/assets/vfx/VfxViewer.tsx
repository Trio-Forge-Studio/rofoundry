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
import "./vfx.css";

type File = {
  file: string;
  effect?: Vfx | undefined;
  fingerprint?: string | undefined;
  error?: string | undefined;
};

const noWorktree = Atom.make(AsyncResult.success<readonly VfxEntry[]>([]));
const allVisible: ReadonlySet<string> = new Set();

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
      <p className="vfx-load" role="status">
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
    <div className="vfx-browser">
      <div className="vfx-layout">
        {effect ? (
          <VfxStage
            key={viewKey}
            effect={effect}
            source={active ? "vfx/" + active.file : t.assets.vfx.example}
            stale={Boolean(active?.error || error)}
            hidden={hidden}
            light={light}
            onLight={setLight}
          />
        ) : (
          <div className="vfx-no-preview">
            <Sparkles size={30} strokeWidth={1.5} />
            <p>{t.assets.empty.vfx}</p>
          </div>
        )}
        <aside className="vfx-inspector">
          <section aria-label={t.assets.vfx.effects}>
            <h3>{t.assets.vfx.effects}</h3>
            {error && (
              <p className="vfx-file-error" role="alert">
                {error}
              </p>
            )}
            {files.length ? (
              <ul className="vfx-file-list">
                {files.map((file) => {
                  const label = (
                    <>
                      {file.error ? (
                        <AlertTriangle size={16} className="vfx-warning" />
                      ) : (
                        file.effect && (
                          <AssetThumbnail effect={file.effect} fallback={<FileCode size={16} />} />
                        )
                      )}
                      <span>
                        <strong title={file.effect?.name ?? file.file}>
                          {file.effect?.name ?? file.file}
                        </strong>
                        {file.effect && <small title={file.file}>{file.file}</small>}
                      </span>
                    </>
                  );
                  return (
                    <li key={file.file}>
                      {file.effect ? (
                        <button
                          type="button"
                          className="vfx-file"
                          aria-pressed={file.file === active?.file}
                          onClick={() => setSelected(file.file)}
                        >
                          {label}
                        </button>
                      ) : (
                        <div className="vfx-file">{label}</div>
                      )}
                      {file.error && (
                        <p className="vfx-file-error" role="alert">
                          {file.error}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              !error && (
                <p className="vfx-file-hint">
                  {threadId ? t.assets.vfx.emptyWorktree : t.assets.vfx.noWorktree}
                </p>
              )
            )}
          </section>
          {effect && (
            <section aria-label={t.assets.vfx.layers}>
              <h3>{t.assets.vfx.layers}</h3>
              <ul className="vfx-layers">
                {effect.layers.map((layer) => {
                  const visible = !hidden.has(layer.name);
                  return (
                    <li key={layer.name}>
                      <button
                        type="button"
                        aria-label={t.assets.vfx.visible(layer.name)}
                        aria-pressed={visible}
                        className="vfx-layer"
                        onClick={() => {
                          const next = new Set(hidden);
                          if (visible) next.add(layer.name);
                          else next.delete(layer.name);
                          setLayerVisibility({ file: viewKey, hidden: next });
                        }}
                      >
                        <span
                          className="vfx-swatch"
                          style={{
                            backgroundImage:
                              "linear-gradient(135deg," +
                              layer.color
                                .map(([time, color]) => color + " " + time * 100 + "%")
                                .join(",") +
                              ")",
                          }}
                        />
                        <span>
                          <strong title={layer.name}>{layer.name}</strong>
                          <small>{t.assets.vfx.kinds[layer.kind]}</small>
                        </span>
                        {visible ? <Eye size={16} /> : <EyeOff size={16} />}
                      </button>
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
