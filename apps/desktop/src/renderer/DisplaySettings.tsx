import { useMessages } from "./i18n/runtime.ts";
import { ArrowUp, FileCode, RotateCcw } from "./icons.tsx";
import { updateAppearance, useAppearance } from "./appearance.ts";
import { FileChip } from "./FileChip.tsx";
import {
  accents,
  stages,
  chatWidths,
  fonts,
  layoutDefaults,
  monoFonts,
  rowSizes,
  typeDefaults,
} from "./themes.ts";
import { Select } from "./ui/select.tsx";
import { Button } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { ColorInput } from "./ui/input.tsx";
import { SettingsGroup, SettingsRow, SettingsTitle } from "./ui/settings.tsx";
import { Slider } from "./ui/slider.tsx";
import { Switch } from "./ui/switch.tsx";

function Heading({ title, reset }: { title: "interface" | "typography"; reset: () => void }) {
  const t = useMessages().appearance;
  return (
    <SettingsTitle title={t[title]}>
      <Button
        aria-label={title === "interface" ? t.resetInterface : t.resetTypography}
        onClick={reset}
      >
        <RotateCcw size={14} />
        {t.reset}
      </Button>
    </SettingsTitle>
  );
}
function Range({
  name,
  label,
  min,
  max,
}: {
  name: "contrast" | "opacity";
  label: string;
  min: number;
  max: number;
}) {
  const t = useMessages().appearance;
  const value = useAppearance()[name];
  return (
    <SettingsRow title={label}>
      <div className="flex items-center gap-3">
        <output className="rounded-md border border-line bg-canvas px-2 py-1 text-xs tabular-nums">
          {t.percent(value)}
        </output>
        <Slider
          aria-label={label}
          min={min}
          max={max}
          value={value}
          onChange={(event) => updateAppearance({ [name]: event.target.valueAsNumber })}
        />
      </div>
    </SettingsRow>
  );
}
export function InterfaceSettings() {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  return (
    <section className="mt-7" aria-label={t.interface}>
      <Heading title="interface" reset={() => updateAppearance(layoutDefaults)} />
      <SettingsGroup>
        <SettingsRow title={t.focus}>
          <div className="flex items-center gap-2">
            <span className="size-4 rounded-full bg-ember" />
            <Select
              label={t.focus}
              value={prefs.focus}
              items={accents.map((value) => ({ value, label: t[value] }))}
              onValueChange={(focus) => updateAppearance({ focus })}
            />
          </div>
        </SettingsRow>
        <SettingsRow title={t.stage}>
          <div className="flex items-center gap-2">
            {prefs.stage === "customColor" && (
              <ColorInput
                aria-label={t.customColor}
                value={prefs.stageColor}
                onChange={(event) => updateAppearance({ stageColor: event.target.value })}
              />
            )}
            <Select
              label={t.stage}
              value={prefs.stage}
              items={stages.map((value) => ({ value, label: t[value] }))}
              onValueChange={(stage) => updateAppearance({ stage })}
            />
          </div>
        </SettingsRow>
        <Range label={t.contrast} name="contrast" min={80} max={145} />
        <Range label={t.opacity} name="opacity" min={40} max={100} />
        <SettingsRow title={t.width}>
          <Select
            label={t.width}
            value={prefs.width}
            items={chatWidths.map((value) => ({ value, label: t[value] }))}
            onValueChange={(width) => updateAppearance({ width })}
          />
        </SettingsRow>
        <SettingsRow title={t.spacing}>
          <Select
            label={t.spacing}
            value={prefs.rows}
            items={rowSizes.map((value) => ({ value, label: t[value] }))}
            onValueChange={(rows) => updateAppearance({ rows })}
          />
        </SettingsRow>
        <SettingsRow title={t.branch}>
          <Switch
            label={t.branch}
            checked={prefs.branch}
            onCheckedChange={(branch) => updateAppearance({ branch })}
          />
        </SettingsRow>
        <SettingsRow title={t.stats}>
          <Switch
            label={t.stats}
            checked={prefs.stats}
            onCheckedChange={(stats) => updateAppearance({ stats })}
          />
        </SettingsRow>
      </SettingsGroup>
      <div className="mt-3 rounded-2xl border border-line ember-glow p-6" aria-label={t.preview}>
        <div
          className={cn(
            "mx-auto max-w-full",
            prefs.width === "Full" ? "w-full" : "w-[calc(var(--chat-width)/2)]",
          )}
        >
          <div className="mb-4 text-ink">{t.review}</div>
          <div className="composer-glass flex items-center justify-between rounded-xl p-3 pl-4">
            {t.message} <ArrowUp className="rounded-full bg-ember p-1 text-on-ember" size={26} />
          </div>
        </div>
      </div>
    </section>
  );
}
function FontSize({
  label,
  value,
  min,
  max,
  set,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  set: (value: number) => void;
}) {
  const items = Array.from({ length: max - min + 1 }, (_, i) => ({
    label: i + min + " px",
    value: String(i + min),
  }));
  return (
    <Select
      label={label}
      value={String(value)}
      items={items}
      onValueChange={(v) => set(Number(v))}
    />
  );
}

export function TypographySettings() {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  return (
    <section className="mt-7" aria-label={t.typography}>
      <Heading title="typography" reset={() => updateAppearance(typeDefaults)} />
      <SettingsGroup>
        <div>
          <SettingsRow wrap title={t.font}>
            <div className="flex gap-2">
              <Select
                label={t.font}
                value={prefs.font}
                items={fonts.map((value) => ({
                  value,
                  label: value === "System" ? t.system : value,
                }))}
                onValueChange={(font) => updateAppearance({ font })}
              />
              <FontSize
                label={t.fontSize}
                value={prefs.fontSize}
                min={12}
                max={18}
                set={(fontSize) => updateAppearance({ fontSize })}
              />
            </div>
          </SettingsRow>
          <p className="mx-5 mb-5 rounded-lg border border-line bg-canvas p-4 leading-relaxed">
            {t.changed} <FileChip>RespawnService.ts</FileChip> {t.coins}
          </p>
        </div>
        <div>
          <SettingsRow wrap title={t.mono}>
            <div className="flex gap-2">
              <Select
                label={t.mono}
                value={prefs.mono}
                items={monoFonts.map((value) => ({ value, label: value }))}
                onValueChange={(mono) => updateAppearance({ mono })}
              />
              <FontSize
                label={t.monoSize}
                value={prefs.monoSize}
                min={11}
                max={16}
                set={(monoSize) => updateAppearance({ monoSize })}
              />
            </div>
          </SettingsRow>
          <div className="mx-5 mb-5 overflow-hidden rounded-lg border border-line bg-canvas">
            <div className="flex items-center gap-2 border-b border-line px-4 py-2">
              <FileCode size={14} className="text-code" />
              RespawnService.ts<span className="ml-auto text-danger">−1</span>
              <span className="text-success">+1</span>
            </div>
            <pre
              className={cn(
                "overflow-x-auto py-2 leading-6 *:block *:px-4",
                prefs.wrap ? "whitespace-pre-wrap" : "whitespace-pre",
              )}
            >
              <span>
                {" "}
                <b className="text-code">function</b> respawn(player) {"{"}
              </span>
              <span className="bg-danger/10 text-danger">− spawnAt(player, dock)</span>
              <span className="bg-success/10 text-success">
                + spawnAt(player, getLastCheckpoint(player) ?? dock)
              </span>
              <span>{"  }"}</span>
            </pre>
          </div>
        </div>
        <SettingsRow title={t.wrap}>
          <Switch
            label={t.wrap}
            checked={prefs.wrap}
            onCheckedChange={(wrap) => updateAppearance({ wrap })}
          />
        </SettingsRow>
      </SettingsGroup>
    </section>
  );
}
