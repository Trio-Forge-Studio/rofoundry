import type { Vfx, VfxEntry } from "@rofoundry/contracts";
import { useState } from "react";
import { Eye, EyeOff } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { Pressable } from "../../ui/button.tsx";
import { cn } from "../../ui/cn.ts";
import { StageNotice } from "../art/StageNotice.tsx";
import { useStudioLight } from "../StudioAxes.tsx";
import { VfxStage } from "./VfxStage.tsx";

/** One effect of a worktree. An invalid edit leaves the last valid version on stage. */
export default function VfxViewer({
  entry,
  listError,
  refresh,
}: {
  entry: VfxEntry;
  /** Why the worktree could not be read again. */
  listError: string;
  refresh: () => void;
}) {
  const t = useMessages();
  const [effect, setEffect] = useState<Vfx>();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [light, setLight] = useStudioLight();
  // Each read of the worktree makes a new object, and only a changed file restarts the stage.
  if ("effect" in entry && JSON.stringify(entry.effect) !== JSON.stringify(effect))
    setEffect(entry.effect);

  const invalid = "error" in entry ? entry.error : undefined;
  const notice = listError ? (
    <StageNotice
      title={t.assets.vfx.loadFailed}
      details={listError}
      action={{ label: t.assets.retry, run: refresh }}
    />
  ) : (
    invalid !== undefined && <StageNotice title={t.art.unreadable(entry.file)} details={invalid} />
  );
  if (!effect) return <div className="grid flex-1 place-content-center text-sm">{notice}</div>;
  return (
    <div className="@container min-h-0 flex-1 overflow-auto pb-0.5">
      <div className="grid h-full min-h-[330px] grid-cols-[minmax(0,1fr)_clamp(176px,25cqi,274px)] gap-(--gap) @max-[575px]:h-auto @max-[575px]:grid-cols-[minmax(0,1fr)]">
        <VfxStage
          effect={effect}
          source={"vfx/" + entry.file}
          stale={invalid !== undefined || listError !== ""}
          hidden={hidden}
          light={light}
          onLight={setLight}
          viewport="min-h-[210px] @max-[575px]:min-h-[clamp(210px,53cqi,360px)]"
        />
        <aside
          className="min-w-0 overflow-auto rounded-2xl border border-edge bg-panel p-3 text-panel-ink shadow-lift"
          aria-label={t.assets.vfx.layers}
        >
          {notice && <div className="mb-3 flex text-xs">{notice}</div>}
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
                    className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-xs leading-normal text-panel-muted hover:bg-raised"
                    onClick={() => {
                      const next = new Set(hidden);
                      if (visible) next.add(layer.name);
                      else next.delete(layer.name);
                      setHidden(next);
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
                    <span className="min-w-0 flex-1">
                      <strong
                        className={cn(
                          "block truncate font-medium",
                          visible ? "text-panel-ink" : "text-panel-muted",
                        )}
                        title={layer.name}
                      >
                        {layer.name}
                      </strong>
                      <small className="mt-px block truncate text-2xs leading-normal">
                        {t.assets.vfx.kinds[layer.kind]}
                      </small>
                    </span>
                    {visible ? <Eye size={16} /> : <EyeOff size={16} />}
                  </Pressable>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
