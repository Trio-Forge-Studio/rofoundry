import { useMessages } from "./i18n/runtime.ts";
import { Popover } from "@base-ui/react/popover";
import {
  modelEffort,
  type Model,
  PermissionMode,
  type Provider,
  type TurnOptions,
} from "@rofoundry/contracts";
import { Zap, Lock, Pencil, ShieldCheck, ShieldOff } from "./icons.tsx";
import { useRef, useState, type RefObject } from "react";
import { EffortColumn } from "./Effort.tsx";
import { ModelPopover, type ModelCatalogs } from "./ModelPopover.tsx";

import { ProviderMark } from "./ProviderControls.tsx";
import { useProviderNames } from "./providers.ts";
import { useShortcutLabels } from "./keybindings/store.ts";
import { buttonVariants } from "./ui/button.tsx";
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
  disabled,
}: {
  mode: PermissionMode;
  autoMode: boolean | undefined;
  onChange: (value: PermissionMode) => void;
  disabled: boolean;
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
        className={buttonVariants({ variant: "tray", size: "tray" })}
        disabled={disabled}
        aria-label={t.permissionMode}
        title={selected.label}
        aria-description={describe(mode)}
      >
        <SelectedIcon size={16} />
        <span className="@max-[460px]:hidden">{selected.label}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="z-50">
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

/** The model of the next message with its effort and speed, then its permissions. */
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
  const shortcut = useShortcutLabels()("composer.pickModel");
  const { model, mode, fast, effort } = settings;
  const missing = !!model && catalogs[provider].missing(model);
  const name = missing ? t.unavailable(model) : (selected?.name ?? model) || names[provider];
  // A model its provider has not listed yet still shows its saved effort.
  const level = !missing && selected?.efforts?.length !== 1 && effort && t.efforts[effort];
  const description = [names[provider], name, level, fast && t.fastMode]
    .filter(Boolean)
    .join(" · ");
  function choose(id: Provider, key: string) {
    const same = id === provider && key === model;
    const next = modelEffort(
      catalogs[id].models.find((item) => item.id === key),
      same ? effort : undefined,
    );
    configure(id, { mode, model: key, fast: fast && same, ...(next && { effort: next }) });
  }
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
          options: (
            <EffortColumn
              model={selected}
              value={effort}
              onChange={(next) => configure(provider, { ...settings, effort: next })}
              fast={fast}
              onFastChange={(next) => configure(provider, { ...settings, fast: next })}
            />
          ),
        }}
      >
        <Popover.Trigger
          className={cn(buttonVariants({ variant: "tray", size: "tray" }), "min-w-0 shrink")}
          disabled={disabled}
          aria-label={label}
          aria-description={description}
          aria-keyshortcuts={shortcut.aria}
          title={shortcut.title(description)}
        >
          <ProviderMark id={provider} size={14} />
          <span className="truncate">{name}</span>
          {level && <span className="font-normal @max-[300px]:hidden">{level}</span>}
          {fast && <Zap size={14} filled className="text-warning" />}
        </Popover.Trigger>
      </ModelPopover>
      <Permissions
        mode={mode}
        autoMode={selected?.autoMode}
        disabled={disabled}
        onChange={(next) => configure(provider, { ...settings, mode: next })}
      />
    </>
  );
}
