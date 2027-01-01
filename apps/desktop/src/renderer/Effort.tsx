import { useMessages, registry, messagesAtom } from "./i18n/runtime.ts";
import { Pressable } from "./ui/button.tsx";
import { Switch } from "./ui/switch.tsx";
import { Check, Zap } from "./icons.tsx";
import { modelEffort, type Model, type ReasoningEffort } from "@rofoundry/contracts";

export function effortItems(model: Model | undefined, t = registry.get(messagesAtom).models) {
  return (model?.efforts ?? []).map((value) => ({
    value,
    label: t.efforts[value],
  }));
}

/** The effort levels and the speed of the chosen model, in the column beside the model list. */
export function EffortColumn({
  model,
  value,
  onChange,
  fast,
  onFastChange,
}: {
  model: Model | undefined;
  value: ReasoningEffort | undefined;
  onChange: (value: ReasoningEffort) => void;
  fast: boolean;
  onFastChange: (fast: boolean) => void;
}) {
  const t = useMessages().models;
  const efforts = effortItems(model, t);
  const selected = modelEffort(model, value);
  return (
    <>
      <div className="mx-3 flex h-10 flex-none items-center text-current/68">{t.effortTitle}</div>
      <div role="group" aria-label={t.reasoning} className="min-h-0 flex-1 overflow-auto px-1.5">
        {efforts.length > 1
          ? efforts.map((item) => (
              <Pressable
                type="button"
                key={item.value}
                className="mb-0.5 flex h-7.5 w-full items-center justify-between rounded-sm px-2 text-left last:mb-0 not-aria-pressed:hover:bg-current/9 aria-pressed:bg-selection aria-pressed:text-selection-ink"
                aria-pressed={item.value === selected}
                onClick={() => onChange(item.value)}
              >
                {item.label}
                {item.value === selected && <Check size={13} />}
              </Pressable>
            ))
          : model && <p className="px-2 py-1.5 text-current/68">{t.noEfforts}</p>}
      </div>
      {model?.fast && (
        <label className="mx-3 flex flex-none cursor-pointer items-center gap-1.5 py-2.5">
          <Zap size={15} filled className={fast ? "text-warning" : "text-current/68"} />
          <span className="flex-1">{t.fast}</span>
          <Switch label={t.fastMode} checked={fast} onCheckedChange={onFastChange} />
        </label>
      )}
    </>
  );
}
