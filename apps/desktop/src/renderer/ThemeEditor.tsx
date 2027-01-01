import { useMessages } from "./i18n/runtime.ts";
import * as Schema from "effect/Schema";
import { ArrowUp, CircleCheck, Download, MessageSquare, Moon, Sun, Trash2 } from "./icons.tsx";
import { useState } from "react";
import { updateAppearance, useAppearance, useMode } from "./appearance.ts";
import { paletteColors } from "./palette.ts";
import { FileChip } from "./FileChip.tsx";
import {
  hex,
  modes,
  removeTheme,
  saveTheme,
  themeFile,
  type Mode,
  type Palette,
  type SavedTheme,
  type Theme,
} from "./themes.ts";
import { Button, IconButton } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { ColorInput, Input } from "./ui/input.tsx";
import { Segment, SegmentItem } from "./ui/segment.tsx";
import { SettingsPage } from "./ui/settings.tsx";

const fields = [
  "canvas",
  "sidebar",
  "panel",
  "selection",
  "bubble",
  "text",
  "accent",
  "code",
  "success",
  "danger",
] as const satisfies readonly (keyof Palette)[];
const valid = Schema.is(hex);
function download(theme: Theme) {
  const href = URL.createObjectURL(new Blob([themeFile(theme)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = href;
  link.download = theme.name.replace(/[^\p{L}\p{N} -]/gu, "_") + ".json";
  link.click();
  URL.revokeObjectURL(href);
}

function ThemeSample({ palette }: { palette: Palette }) {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  const colors = paletteColors(palette, prefs.contrast, prefs.opacity);
  const paint = (sample: HTMLDivElement | null) => {
    for (const [role, value] of Object.entries(colors)) {
      sample?.style.setProperty("--color-" + role, value);
    }
  };
  return (
    <div ref={paint} className="flex overflow-hidden rounded-2xl border border-line text-sm">
      <div className="flex flex-col gap-1 bg-sidebar p-3 text-sidebar-ink">
        <div className="flex items-center gap-2 rounded-md bg-selection px-3 py-2 text-selection-ink">
          <MessageSquare size={14} />
          {t.respawn}
        </div>
        <div className="flex items-center gap-2 px-3 py-2">
          <MessageSquare size={14} />
          {t.glider}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4 bg-canvas p-4 text-ink">
        <span className="self-end rounded-xl bg-bubble px-4 py-2 text-bubble-ink">{t.keep}</span>
        <div className="flex flex-wrap items-center gap-2">
          <CircleCheck size={16} className="text-success" />
          {t.updated} <FileChip>RespawnService.ts</FileChip>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-edge bg-panel p-2 pl-4 text-panel-muted">
          {t.message} <ArrowUp className="rounded-full bg-ember p-1 text-on-ember" size={24} />
        </div>
      </div>
    </div>
  );
}

export function ThemeEditor({
  initial,
  close,
}: {
  initial: Theme | SavedTheme;
  close: () => void;
}) {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  const current = useMode();
  const [mode, setMode] = useState<Mode>(current);
  const [draft, setDraft] = useState<Theme>(initial);
  const [deleting, confirm] = useState(false);
  const existing = "id" in initial;
  const theme = { ...draft, name: draft.name.trim() };
  const ready = !!theme.name && modes.every((m) => fields.every((key) => valid(theme[m][key])));
  const colors = draft[mode];
  const setColor = (key: keyof Palette, value: string) =>
    setDraft({ ...draft, [mode]: { ...colors, [key]: value } });
  const sample = { ...colors };
  for (const key of fields) if (!valid(colors[key])) sample[key] = initial[mode][key];
  return (
    <SettingsPage>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <label className="flex-1">
          <span className="font-semibold">{t.themeName}</span>
          <Input
            maxLength={32}
            autoComplete="off"
            className="mt-2 block w-full"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
        <Segment>
          {modes.map((m) => (
            <SegmentItem key={t[m]} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === "dark" ? <Moon size={14} /> : <Sun size={14} />}
              {t[m]}
            </SegmentItem>
          ))}
        </Segment>
      </div>
      <ThemeSample palette={sample} />
      <div className="my-4 grid grid-cols-2 gap-x-6">
        {fields.map((key) => (
          <div key={key} className="flex items-center gap-2 border-b border-line py-2">
            <label htmlFor={"color-" + key} className="mr-auto text-sm font-medium">
              {t[key]}
            </label>
            <ColorInput
              aria-label={t.pick(t[key].toLowerCase())}
              value={sample[key]}
              onChange={(event) => setColor(key, event.target.value)}
            />
            <Input
              mono
              size="sm"
              className="h-8 w-24 flex-none"
              id={"color-" + key}
              aria-label={t.hex(t[key])}
              spellCheck={false}
              aria-invalid={!valid(colors[key])}
              maxLength={7}
              value={colors[key]}
              onChange={(event) => setColor(key, event.target.value)}
            />
          </div>
        ))}
      </div>
      <p role="status" className={cn("mt-3 text-sm", ready ? "text-muted" : "text-danger")}>
        {ready ? t.legibility : !theme.name ? t.nameRequired : t.hexRequired}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {existing && deleting ? (
          <>
            <strong className="mr-auto font-semibold">{t.confirmDelete}</strong>
            <Button onClick={() => confirm(false)}>{t.cancel}</Button>
            <Button
              onClick={() => {
                updateAppearance(removeTheme(prefs, initial.id));
                close();
              }}
            >
              {t.deleteTheme}
            </Button>
          </>
        ) : (
          <>
            <Button disabled={!ready} onClick={() => download(theme)}>
              <Download size={14} />
              {t.exportJson}
            </Button>
            {existing && (
              <IconButton
                aria-label={t.deleteTheme}
                title={t.deleteTheme}
                onClick={() => confirm(true)}
              >
                <Trash2 size={15} />
              </IconButton>
            )}
            <Button variant="ghost" className="ml-auto" onClick={close}>
              {t.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={!ready}
              onClick={() => {
                updateAppearance(
                  saveTheme(prefs, { ...theme, id: existing ? initial.id : crypto.randomUUID() }),
                );
                close();
              }}
            >
              {t.save}
            </Button>
          </>
        )}
      </div>
    </SettingsPage>
  );
}
