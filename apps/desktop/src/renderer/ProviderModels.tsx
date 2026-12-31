import { useMessages } from "./i18n/runtime.ts";
import type { Provider } from "@rofoundry/contracts";
import { CustomModelForm } from "./CustomModelForm.tsx";
import { ArrowDown, ArrowUp, Plus, Star, Trash2 } from "./icons.tsx";
import { useState } from "react";
import {
  allModels,
  modelGroups,
  moveModel,
  removeCustom,
  toggleFavorite,
  visibility,
  type Preference,
} from "./modelPreferences.ts";
import { change } from "./providers.ts";
import { ModelSetting } from "./ModelSetting.tsx";
import { Button, IconButton } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Input } from "./ui/input.tsx";
import { Switch } from "./ui/switch.tsx";

export function ProviderModels({
  id,
  pref,
  filterRef,
}: {
  id: Provider;
  pref: Preference;
  filterRef: React.Ref<HTMLInputElement>;
}) {
  const t = useMessages().models;
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);

  const [hiddenGroup, setHiddenGroup] = useState(pref.hidden);
  const models = allModels(pref);
  const visible = models.filter((m) => !pref.hidden.includes(m.id));
  const query = filter.trim().toLowerCase();
  const groups = modelGroups(models, hiddenGroup, pref.favorites, t);
  const matches = (m: { name: string; id: string }) =>
    (m.name + " " + m.id).toLowerCase().includes(query);
  const patch = (update: Partial<Preference>) => change(id, update);
  return (
    <section className="px-4 pt-5 pb-4">
      <h3 className="text-base font-semibold">{t.models}</h3>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <Input
          ref={filterRef}
          size="sm"
          type="search"
          aria-label={t.filter}
          placeholder={t.filter}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="h-7 max-w-56 min-w-28"
        />
        {models.length > 0 && (
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={() => {
              const next = visibility(
                pref,
                models.map((m) => m.id),
                !visible.length,
              );
              setHiddenGroup(next.hidden);
              patch(next);
            }}
          >
            {visible.length ? t.disableAll : t.enableAll}
          </Button>
        )}
        {models.length > visible.length && (
          <span className="text-muted">{t.hidden(models.length - visible.length)}</span>
        )}
      </div>
      {adding ? (
        <CustomModelForm
          pref={pref}
          onAdd={(key) => {
            setHiddenGroup((ids) => ids.filter((modelId) => modelId !== key));
            setFilter("");
            setAdding(false);
          }}
          id={id}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <Button
          variant="ghost"
          size="xs"
          className="mt-2 ml-auto flex"
          onClick={() => setAdding(true)}
        >
          <Plus size={13} />
          {t.addCustom}
        </Button>
      )}
      <div className="mt-2">
        {!models.some(matches) && (
          <p className="py-3 text-xs text-muted">{query ? t.emptyFilter : t.emptyProvider}</p>
        )}
        {groups.map((group) => {
          const rows = group.rows.filter(matches);
          if (!rows.length) return null;
          return (
            <div key={group.label} className="not-first:mt-3.5">
              {group.label && (
                <h4 className="flex h-7 items-center text-xs text-muted">{group.label}</h4>
              )}
              {rows.map((model, index) => {
                const key = model.id;
                const starred = pref.favorites?.includes(key) ?? false;
                const hidden = pref.hidden.includes(key);
                return (
                  <div
                    key={key}
                    className={cn(
                      "-mx-2 grid h-7 grid-cols-[24px_minmax(0,1fr)_54px_88px_26px] items-center gap-2 rounded-md px-2 text-ink/90 hover:bg-raised/60 motion-safe:transition",
                      hidden && "opacity-45 has-focus-visible:opacity-80",
                    )}
                  >
                    <IconButton
                      aria-pressed={starred}
                      aria-label={t.favorite(key)}
                      title={starred ? t.removeFavorite : t.addFavorite}
                      tone="accent"
                      size="xs"
                      onClick={() => {
                        setHiddenGroup((ids) => ids.filter((modelId) => modelId !== key));
                        patch(toggleFavorite(pref, key));
                      }}
                    >
                      <Star size={13} filled={starred} />
                    </IconButton>
                    <div
                      className="flex min-w-0 items-baseline gap-2"
                      title={model.name + " · " + key}
                    >
                      <span className="truncate font-semibold">{model.name}</span>
                      {model.name !== key && (
                        <span className="min-w-0 truncate font-mono text-2xs text-muted/70">
                          {key}
                        </span>
                      )}
                    </div>
                    <span className="text-2xs text-muted/80">{model.fast && t.fastBadge}</span>
                    <div className="flex items-center justify-end gap-0.5">
                      {pref.custom.includes(key) && (
                        <IconButton
                          aria-label={t.removeModel(key)}
                          title={t.removeCustom}
                          tone="danger"
                          size="xs"
                          onClick={() => patch(removeCustom(pref, key))}
                        >
                          <Trash2 size={13} />
                        </IconButton>
                      )}
                      {!hidden && (
                        <>
                          <IconButton
                            size="xs"
                            title={t.moveUp}
                            aria-label={t.moveModelUp(key)}
                            disabled={!!query || !index}
                            onClick={() => patch(moveModel(models, rows, index, -1))}
                          >
                            <ArrowUp size={13} />
                          </IconButton>
                          <IconButton
                            size="xs"
                            title={t.moveDown}
                            aria-label={t.moveModelDown(key)}
                            disabled={!!query || index === rows.length - 1}
                            onClick={() => patch(moveModel(models, rows, index, 1))}
                          >
                            <ArrowDown size={13} />
                          </IconButton>
                        </>
                      )}
                    </div>
                    <Switch
                      size="sm"
                      label={t.enable(key)}
                      checked={!hidden}
                      onCheckedChange={(on) => patch(visibility(pref, [key], on))}
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <strong className="font-semibold">{t.defaultModel}</strong>
        <ModelSetting
          scope={id}
          value={
            visible.some((m) => m.id === pref.preferred)
              ? {
                  provider: id,
                  model: pref.preferred,
                  ...(pref.preferredEffort && { effort: pref.preferredEffort }),
                }
              : undefined
          }
          onChange={(choice) =>
            patch({ preferred: choice?.model ?? "", preferredEffort: choice?.effort })
          }
        />
      </div>
    </section>
  );
}
