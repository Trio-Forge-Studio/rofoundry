import { cva } from "class-variance-authority";
import { useMessages } from "./i18n/runtime.ts";
import { Copy, Monitor, Moon, Pencil, Plus, Sun, Upload } from "./icons.tsx";
import { useRef, useState } from "react";
import { InterfaceSettings, TypographySettings } from "./DisplaySettings.tsx";
import { updateAppearance, useAppearance } from "./appearance.ts";
import {
  builtins,
  modes,
  readTheme,
  themeFor,
  type Palette,
  type SavedTheme,
  type Theme,
} from "./themes.ts";
import { ThemeEditor } from "./ThemeEditor.tsx";
import { Button, IconButton, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Input } from "./ui/input.tsx";
import { SettingsPage, SettingsTitle } from "./ui/settings.tsx";

const schemes = [
  ["system", Monitor],
  ["light", Sun],
  ["dark", Moon],
] as const;

const cardVariants = cva("relative rounded-2xl border bg-panel/45 p-2 text-sm font-medium", {
  variants: {
    selected: {
      true: "border-ember ring-1 ring-ember",
      false: "border-line hover:border-edge",
    },
  },
});

function Bar({ className }: { className?: string }) {
  return <span className={cn("block h-1.5 rounded-lg bg-current opacity-17", className)} />;
}

/** A small picture of the window. With both modes, the second one covers the right half. */
function Miniature({ colors }: { colors: Palette }) {
  return (
    <span
      className="absolute inset-0 flex bg-canvas text-ink not-first:[clip-path:polygon(55%_0,100%_0,100%_100%,45%_100%)]"
      style={{
        "--color-canvas": colors.canvas,
        "--color-ink": colors.text,
        "--color-sidebar": colors.sidebar,
        "--color-selection": colors.selection,
        "--color-bubble": colors.bubble,
        "--color-panel": colors.panel,
        "--color-ember": colors.accent,
      }}
    >
      <span className="flex w-1/4 flex-col gap-1.5 border-r border-current/10 bg-sidebar px-2 py-3">
        <Bar className="h-2.5 bg-selection opacity-100" />
        <Bar />
        <Bar />
        <Bar />
      </span>
      <span className="flex flex-1 flex-col gap-1.5 px-4 py-3">
        <Bar className="h-3 w-[45%] self-end bg-bubble opacity-100" />
        <Bar className="w-[73%]" />
        <Bar className="w-[52%]" />
        <span className="mt-auto flex h-5 items-center justify-between rounded-md border border-current/15 bg-panel px-1">
          <Bar className="h-1 w-2/5" />
          <span className="size-2.5 rounded-full bg-ember" />
        </span>
      </span>
    </span>
  );
}

function SchemePicker() {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  const light = themeFor(prefs, "light").light;
  const dark = themeFor(prefs, "dark").dark;
  return (
    <div className="mb-6 grid grid-cols-3 gap-3">
      {schemes.map(([scheme, Icon]) => (
        <Pressable
          key={scheme}
          className={cardVariants({ selected: scheme === prefs.scheme })}
          data-scheme={scheme}
          aria-pressed={scheme === prefs.scheme}
          onClick={() => updateAppearance({ scheme })}
        >
          <span
            aria-hidden
            className="relative mb-2 block h-[clamp(72px,12vh,118px)] overflow-hidden rounded-md border border-line"
          >
            {scheme !== "dark" && <Miniature colors={light} />}
            {scheme !== "light" && <Miniature colors={dark} />}
          </span>
          <span className="flex items-center justify-center gap-2">
            <Icon size={14} />
            {t[scheme]}
          </span>
        </Pressable>
      ))}
    </div>
  );
}

function ThemeCard({
  theme,
  builtin,
  edit,
}: {
  theme: SavedTheme;
  builtin: boolean;
  edit: (theme: Theme | SavedTheme) => void;
}) {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  const both = modes.every((mode) => themeFor(prefs, mode).id === theme.id);
  const name = theme.id === "paper" ? t[theme.id] : theme.name;
  return (
    <div className={cn(cardVariants({ selected: both }), "flex h-28 flex-col items-center")}>
      <Pressable
        className="absolute inset-0 flex items-end rounded-2xl py-3 pr-10 pl-4 text-left"
        data-theme-id={theme.id}
        aria-pressed={both}
        title={t.applyBoth(name)}
        onClick={() => updateAppearance({ light: theme.id, dark: theme.id })}
      >
        <strong className="truncate font-semibold">{name}</strong>
      </Pressable>
      <div className="pointer-events-none relative mt-2 flex gap-4">
        {modes.map((mode) => {
          const { accent, sidebar, canvas } = theme[mode];
          const title = t.applyMode(name, mode);
          const used = themeFor(prefs, mode).id === theme.id;
          return (
            <Pressable
              key={mode}
              title={title}
              aria-label={title}
              aria-pressed={used}
              className={cn(
                "pointer-events-auto size-12 rounded-full border border-black/20 theme-sphere shadow-sm outline-offset-3 hover:brightness-110",
                used && !both && "outline-2 outline-ember",
              )}
              style={{ "--accent": accent, "--sidebar": sidebar, "--canvas": canvas }}
              onClick={() => updateAppearance({ [mode]: theme.id })}
            />
          );
        })}
      </div>
      <IconButton
        className="absolute right-2 bottom-2"
        aria-label={builtin ? t.duplicate(name) : t.edit(name)}
        title={builtin ? t.duplicateTheme : t.editTheme}
        onClick={() =>
          edit(builtin ? { name: t.copy(name), light: theme.light, dark: theme.dark } : theme)
        }
      >
        {builtin ? <Copy size={14} /> : <Pencil size={14} />}
      </IconButton>
    </div>
  );
}

export function AppearanceSettings() {
  const t = useMessages().appearance;
  const prefs = useAppearance();
  const [draft, edit] = useState<Theme | SavedTheme>();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const loadFile = async (file: File) => {
    setError("");
    try {
      const theme = file.size <= 64 * 1024 ? readTheme(await file.text()) : undefined;
      if (theme) edit(theme);
      else setError(t.badTheme);
    } catch {
      setError(t.readError);
    }
  };
  if (draft) return <ThemeEditor initial={draft} close={() => edit(undefined)} />;
  return (
    <SettingsPage>
      <SettingsTitle title={t.scheme} />
      <SchemePicker />
      <SettingsTitle title={t.themes}>
        <Button
          onClick={() =>
            edit({
              name: t.myTheme,
              light: themeFor(prefs, "light").light,
              dark: themeFor(prefs, "dark").dark,
            })
          }
        >
          <Plus size={14} />
          {t.create}
        </Button>
        <Button onClick={() => input.current?.click()}>
          <Upload size={14} />
          {t.importFile}
        </Button>
        <Input
          hidden
          ref={input}
          aria-label={t.importTheme}
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void loadFile(file);
          }}
        />
      </SettingsTitle>
      {error && (
        <p role="alert" className="mb-3 text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-3 gap-3">
        {builtins.map((theme) => (
          <ThemeCard key={theme.id} theme={theme} builtin edit={edit} />
        ))}
        {prefs.custom.map((theme) => (
          <ThemeCard key={theme.id} theme={theme} builtin={false} edit={edit} />
        ))}
      </div>
      <InterfaceSettings />
      <TypographySettings />
    </SettingsPage>
  );
}
