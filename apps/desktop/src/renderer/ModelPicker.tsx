import { useMessages } from "./i18n/runtime.ts";
import { Popover } from "@base-ui/react/popover";
import {
  modelEffort,
  type Model,
  PermissionMode,
  type Provider,
  type TurnOptions,
} from "@rofoundry/contracts";
import { ChevronUp, Zap, Lock, Pencil, ShieldCheck, ShieldOff } from "./icons.tsx";
import { useRef, useState, type RefObject } from "react";
import { EffortMeter, EffortSlider, type Effort } from "./Effort.tsx";
import { ModelPopover, type ModelCatalogs } from "./ModelPopover.tsx";

import { ProviderMark } from "./ProviderControls.tsx";
import { useProviderNames } from "./providers.ts";
import { Button, buttonVariants } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { popupVariants } from "./ui/menu.tsx";
import { Segment, SegmentItem } from "./ui/segment.tsx";

const modeIcons = {
  ask: Lock,
  acceptEdits: Pencil,
  auto: ShieldCheck,
  full: ShieldOff,
} satisfies Record<PermissionMode, typeof Lock>;

function Permissions({
  mode,
  autoMode,
  onChange,
  disabled = false,
  size = "md",
}: {
  mode: PermissionMode;
  autoMode: boolean | undefined;
  onChange: (value: PermissionMode) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const t = useMessages().models;
  const [preview, setPreview] = useState<PermissionMode>();
  const active = useRef<HTMLButtonElement>(null);
  const modes = t.modes;
  const SelectedIcon = modeIcons[mode];
  const selected = modes[mode];
  const describe = (value: PermissionMode) =>
    value === "auto" && autoMode === false ? t.supervised : modes[value].description;
  const shown = modes[preview ?? mode];
  return (
    <Popover.Root onOpenChange={() => setPreview(undefined)}>
      <Popover.Trigger
        className={cn(
          buttonVariants({ variant: "ghost", size }),
          "@max-[440px]:gap-1.5 @max-[440px]:px-1.5 @max-[440px]:text-xs",
        )}
        disabled={disabled}
        aria-label={t.permissionMode}
        title={selected.label}
        aria-description={describe(mode)}
      >
        <SelectedIcon size={16} className="text-permission" />
        <span className="@max-[390px]:hidden">{selected.label}</span>
        <ChevronUp size={13} className="opacity-80 @max-[440px]:hidden" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} className="z-50">
          <Popover.Popup
            initialFocus={active}
            className={cn(
              popupVariants({ padding: "panel" }),
              "max-h-(--available-height) w-[min(308px,var(--available-width))] overflow-auto",
            )}
            aria-label={t.permissions}
          >
            <strong className="font-semibold text-panel-muted">{t.permissions}</strong>
            <Segment className="mt-2.5 flex" onPointerLeave={() => setPreview(undefined)}>
              {PermissionMode.literals.map((value) => {
                const Icon = modeIcons[value];
                const { label } = modes[value];
                return (
                  <SegmentItem
                    className="h-7.5 flex-1"
                    key={value}
                    ref={mode === value ? active : undefined}
                    aria-label={label}
                    aria-description={describe(value)}
                    aria-pressed={mode === value}
                    onPointerEnter={() => setPreview(value)}
                    onFocus={() => setPreview(value)}
                    onBlur={() => setPreview(undefined)}
                    onClick={() => {
                      setPreview(value);
                      onChange(value);
                    }}
                  >
                    <Icon size={16} />
                  </SegmentItem>
                );
              })}
            </Segment>
            <div className="mt-2 min-h-14" aria-live="polite">
              <strong className="font-semibold">{shown.label}</strong>
              <p className="mt-0.5 text-xs text-panel-muted">{describe(preview ?? mode)}</p>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

type Props = {
  anchor: RefObject<HTMLDivElement | null>;
  label: string;
  disabled: boolean;
  providers: readonly Provider[];
  catalogs: ModelCatalogs;
  selected: Model | undefined;
  provider: Provider;
  settings: TurnOptions & { mode: PermissionMode; model: string; fast: boolean };
  configure: (id: Provider, settings: TurnOptions) => void;
};

export function ModelPicker({
  anchor,
  label,
  disabled,
  providers,
  catalogs,
  selected,
  provider,
  settings,
  configure,
}: Props) {
  const t = useMessages().models;
  const names = useProviderNames();
  const { model, mode, fast, effort } = settings;
  const missing = !!model && catalogs[provider].missing(model);
  const name = missing ? t.unavailable(model) : (selected?.name ?? model) || names[provider];
  const description = [names[provider], name, t.modes[mode].label].join(" · ");
  function choose(id: Provider, key: string, next?: Effort) {
    const level = modelEffort(
      catalogs[id].models.find((item) => item.id === key),
      next ?? (id === provider && key === model ? effort : undefined),
    );
    configure(id, {
      mode,
      model: key,
      fast: fast && id === provider && key === model,
      ...(level && { effort: level }),
    });
  }
  const setEffort = (value: Effort) => choose(provider, model, value);
  const permissions = {
    mode,
    autoMode: selected?.autoMode,
    disabled,
    onChange: (next: PermissionMode) => configure(provider, { ...settings, mode: next }),
  };
  return (
    <>
      <ModelPopover
        disabled={disabled}
        providers={providers}
        catalogs={catalogs}
        provider={provider}
        model={model}
        onChoose={choose}
        controls={{
          kind: "composer",
          anchor,
          effort,
          footer: (
            <>
              {effort && (selected?.efforts?.length ?? 0) > 1 && (
                <div className="mt-2 flex-none border-t border-current/10 px-3.5 pt-2 pb-2.5">
                  <div className="mb-1.5 flex h-4 items-center gap-1.5 text-current/68">
                    <ProviderMark id={provider} size={14} />
                    <span className="truncate">{name}</span>
                  </div>
                  <EffortSlider model={selected} value={effort} onChange={setEffort} />
                </div>
              )}
              <div className="flex flex-none items-center justify-between border-t border-current/10 px-2.5 py-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!selected?.fast}
                  aria-label={t.fastMode}
                  title={selected?.fast ? t.fastMode : t.fastUnavailable}
                  aria-pressed={fast}
                  onClick={() => configure(provider, { ...settings, fast: !fast })}
                >
                  <Zap size={15} filled className={fast ? "text-warning" : undefined} />
                  {t.fast}
                </Button>
                <Permissions {...permissions} size="sm" />
              </div>
            </>
          ),
        }}
      >
        <div
          className={cn(
            "relative flex h-8 min-w-0 items-center gap-2 rounded-md px-2.5 text-sm whitespace-nowrap @max-[440px]:gap-1.5 @max-[440px]:px-1.5 @max-[440px]:text-xs",
            disabled ? "opacity-50" : "hover:bg-current/9 has-aria-expanded:bg-current/9",
          )}
        >
          {/* The trigger covers the whole control. Only the effort bars lie above it. */}
          <Popover.Trigger
            className="flex max-w-[max(88px,100cqi-320px-3rem)] min-w-0 items-center gap-2 after:absolute after:inset-0 after:rounded-md disabled:opacity-100 @max-[440px]:gap-1.5 @max-[440px]:max-w-[max(88px,100cqi-288px)] @max-[390px]:max-w-[max(88px,100cqi-154px)]"
            disabled={disabled}
            aria-label={label}
            aria-description={description}
            title={description}
          >
            <ProviderMark id={provider} size={16} />
            <span className="truncate">{name}</span>
          </Popover.Trigger>
          <EffortMeter
            key={provider + ":" + model}
            label={t.composerEffort}
            model={selected}
            value={effort}
            onChange={setEffort}
            compact
            disabled={disabled}
          />
          {fast && <Zap size={15} filled className="text-warning @max-[390px]:hidden" />}
          <ChevronUp size={13} className="opacity-80 @max-[390px]:hidden" />
        </div>
      </ModelPopover>
      <Permissions {...permissions} />
    </>
  );
}
