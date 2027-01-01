import { Menu } from "@base-ui/react/menu";
import { useMessages, registry, messagesAtom } from "./i18n/runtime.ts";
import { useState, type PointerEvent } from "react";
import { buttonVariants, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { menuItemVariants, popupVariants } from "./ui/menu.tsx";
import { Slider } from "./ui/slider.tsx";
import { Check, Gauge } from "./icons.tsx";
import { modelEffort, type Model, type ReasoningEffort } from "@rofoundry/contracts";

export type Effort = ReasoningEffort;
type Control = {
  model: Model | undefined;
  value: Effort | undefined;
  onChange: (value: Effort) => void;
};

export function effortItems(model: Model | undefined, t = registry.get(messagesAtom).models) {
  return (model?.efforts ?? []).map((value) => ({
    value,
    label: t.efforts[value],
  }));
}

export function EffortMeter({
  model,
  value,
  onChange,
  label,
  className,
}: Control & {
  label: string;
  className?: string | undefined;
}) {
  const [preview, setPreview] = useState<number>();
  const t = useMessages().models;
  const efforts = effortItems(model, t);
  const last = efforts.length - 1;
  if (last < 1) return null;
  const selected = modelEffort(model, value);
  const current = efforts.findIndex((item) => item.value === selected);
  const index = preview !== undefined && preview <= last ? preview : current;

  function point(event: PointerEvent<HTMLSpanElement>) {
    if (!event.isPrimary) return;
    const target = event.currentTarget;
    const { left, width } = target.getBoundingClientRect();
    const next = Math.min(
      last,
      Math.max(0, Math.floor(((event.clientX - left) * efforts.length) / width)),
    );
    setPreview(next);
    const item = efforts[next];
    if (item && target.hasPointerCapture(event.pointerId)) onChange(item.value);
  }
  return (
    // The bars have no text, so their bottom edge sits on the label's baseline.
    <span className={cn("flex h-full flex-none items-baseline gap-1.5 text-xs", className)}>
      <span aria-hidden="true">{efforts[index]?.label}</span>
      <span
        className="relative flex h-full cursor-pointer touch-none items-end gap-1 px-0.5 pb-2.5 select-none"
        role="slider"
        aria-label={label}
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={current}
        aria-valuetext={efforts[current]?.label}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          point(event);
        }}
        onPointerMove={point}
        onPointerEnter={point}
        onPointerLeave={() => setPreview(undefined)}
        onLostPointerCapture={() => setPreview(undefined)}
        onKeyDown={(event) => {
          const steps: Record<string, number> = {
            ArrowRight: current + 1,
            ArrowUp: current + 1,
            ArrowLeft: current - 1,
            ArrowDown: current - 1,
            Home: 0,
            End: last,
          };
          const next = steps[event.key];
          if (next === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          setPreview(undefined);
          const item = efforts[Math.max(0, Math.min(last, next))];
          if (item) onChange(item.value);
        }}
      >
        {efforts.map((item, i) => (
          <i
            key={item.value}
            className={cn(
              "pointer-events-none h-(--height) w-1 rounded-full bg-current motion-safe:transition-opacity motion-safe:duration-100",
              i > index && "opacity-23",
            )}
            style={{ "--height": 4 + (9 * i) / last + "px" }}
          />
        ))}
      </span>
    </span>
  );
}

/** The effort of the composer's next message, by name. */
export function EffortMenu({ model, value, onChange, disabled }: Control & { disabled: boolean }) {
  const t = useMessages().models;
  const efforts = effortItems(model, t);
  const selected = modelEffort(model, value);
  const label = efforts.find((item) => item.value === selected)?.label;
  if (efforts.length < 2 || !label) return null;
  return (
    <Menu.Root>
      <Menu.Trigger
        className={buttonVariants({ variant: "tray", size: "tray" })}
        disabled={disabled}
        aria-label={t.composerEffort}
        aria-description={label}
        title={t.reasoning}
      >
        <Gauge size={16} />
        <span className="@max-[300px]:hidden">{label}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="end" sideOffset={6} className="z-50">
          <Menu.Popup className={popupVariants()}>
            <Menu.RadioGroup value={selected} onValueChange={onChange}>
              {efforts.map((item) => (
                <Menu.RadioItem
                  key={item.value}
                  value={item.value}
                  closeOnClick
                  className={cn(menuItemVariants(), "justify-between")}
                >
                  {item.label}
                  <Menu.RadioItemIndicator>
                    <Check size={14} />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function EffortSlider({ model, value, onChange }: Control) {
  const t = useMessages().models;
  const efforts = effortItems(model, t);
  const last = efforts.length - 1;
  if (last < 1) return null;
  const index = efforts.findIndex((item) => item.value === value);
  const long = last >= 4;
  return (
    <div className={long ? "mx-3.5" : undefined}>
      <div className="group/track relative h-6 rounded-full bg-current/5 px-2.5 inset-ring inset-ring-current/10 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ember">
        <div
          className="pointer-events-none absolute inset-y-0 left-3 w-[calc((100%-1.5rem)*var(--progress))] duration-120 group-active/track:transition-none before:absolute before:-inset-x-3 before:inset-y-0 before:rounded-full before:bg-linear-to-r before:from-ember/10 before:to-ember/37 after:absolute after:top-0.5 after:right-0 after:size-5 after:translate-x-1/2 after:rounded-md after:bg-current after:shadow-sm after:shadow-black/40 motion-safe:transition-all"
          style={{ "--progress": index / last }}
        />
        <div className="flex h-full items-center justify-between">
          {efforts.map((item) => (
            <i key={item.value} className="size-1 rounded-full bg-current opacity-30" />
          ))}
        </div>
        <div className="absolute inset-0 opacity-0">
          <Slider
            variant="overlay"
            className="touch-none [&::-webkit-slider-thumb]:w-6"
            min={0}
            max={last}
            value={index}
            aria-label={t.reasoning}
            aria-valuetext={efforts[index]?.label}
            onChange={(e) => {
              const item = efforts[e.target.valueAsNumber];
              if (item) onChange(item.value);
            }}
          />
        </div>
      </div>
      <div className="relative mx-3 mt-1 h-5.5">
        {efforts.map((item, i) => (
          <Pressable
            type="button"
            key={item.value}
            className={cn(
              "absolute left-(--left) flex h-5.5 -translate-x-1/2 items-center rounded-md whitespace-nowrap text-current/68 hover:bg-current/9 hover:text-current aria-pressed:font-semibold aria-pressed:text-current",
              long ? "text-2xs" : "px-0.75 text-xs",
            )}
            aria-pressed={item.value === value}
            style={{ "--left": (i / last) * 100 + "%" }}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </Pressable>
        ))}
      </div>
    </div>
  );
}
