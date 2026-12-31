import { useMessages } from "./i18n/runtime.ts";
import { Dialog } from "@base-ui/react/dialog";
import { ProjectEmoji, type ProjectIcon } from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import { useRef, useState } from "react";

import PhosphorMark, { defaultIcon, iconLabel, searchIcons } from "./PhosphorMark.tsx";
import { Button, buttonVariants, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Backdrop, DialogClose, DialogPopup } from "./ui/dialog.tsx";
import { Input, SearchField } from "./ui/input.tsx";
import { Segment, SegmentItem } from "./ui/segment.tsx";

const defaultColor = "#3b82f6";
const colors = [
  ["Slate", "#94a3b8"],
  ["Red", "#ef4444"],
  ["Orange", "#f97316"],
  ["Amber", "#f59e0b"],
  ["Yellow", "#eab308"],
  ["Lime", "#84cc16"],
  ["Green", "#22c55e"],
  ["Emerald", "#10b981"],
  ["Teal", "#14b8a6"],
  ["Cyan", "#06b6d4"],
  ["Sky", "#0ea5e9"],
  ["Blue", defaultColor],
  ["Indigo", "#6366f1"],
  ["Violet", "#8b5cf6"],
  ["Purple", "#a855f7"],
  ["Fuchsia", "#d946ef"],
  ["Pink", "#ec4899"],
  ["Rose", "#f43f5e"],
] as const;
const emojiChoices = [
  "💻",
  "🛠️",
  "🚀",
  "🤖",
  "✨",
  "⚡",
  "🌐",
  "📱",
  "🖥️",
  "⌨️",
  "⚙️",
  "🗄️",
  "☁️",
  "📦",
  "📚",
  "🧪",
  "🔒",
  "🎮",
  "🎵",
  "🎬",
  "🗺️",
  "🛍️",
  "🔥",
  "💡",
  "🧩",
  "📊",
  "🧠",
  "🦄",
  "🐙",
  "🌱",
];
const isEmoji = Schema.is(ProjectEmoji);
const tile =
  "grid size-10 place-items-center rounded-md hover:bg-raised aria-pressed:bg-raised aria-pressed:inset-ring aria-pressed:inset-ring-edge";

export default function ProjectIconDialog({
  icon,
  save,
  close,
}: {
  icon: ProjectIcon;
  save: (icon: ProjectIcon) => Promise<boolean>;
  close: () => void;
}) {
  const t = useMessages();
  const [tab, setTab] = useState<"Icons" | "Emoji">(icon.kind === "emoji" ? "Emoji" : "Icons");
  const [name, setName] = useState(icon.kind === "phosphor" ? icon.name : defaultIcon);
  const [color, setColor] = useState(
    icon.kind === "phosphor" && icon.color ? icon.color.toLowerCase() : defaultColor,
  );
  const customColor = !colors.some(([, hex]) => hex === color);
  const [emoji, setEmoji] = useState(icon.kind === "emoji" ? icon.value : "");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const value = emoji.trim();
  const valid = isEmoji(value);
  const draft: ProjectIcon =
    tab === "Emoji" ? { kind: "emoji", value } : { kind: "phosphor", name, color };
  return (
    <Dialog.Portal>
      <Backdrop forceRender />
      <DialogPopup
        size="custom"
        initialFocus={input}
        className="max-h-[90vh] w-[512px] max-w-[94vw] flex-col"
      >
        <div className="flex min-h-0 flex-col overflow-y-auto p-6">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-xl font-semibold tracking-tight">
              {t.projects.chooseProjectIcon}
            </Dialog.Title>
            <DialogClose label={t.projects.closeIcon} />
          </div>
          <Dialog.Description className="mt-2 text-muted">
            {t.projects.chooseType}
          </Dialog.Description>
          <Segment className="mt-4 mb-3 self-start" aria-label={t.projects.iconType}>
            {(["Icons", "Emoji"] as const).map((item) => (
              <SegmentItem key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>
                {t.projects.iconTabs[item]}
              </SegmentItem>
            ))}
          </Segment>
          {tab === "Icons" ? (
            <>
              <div className="mb-1 text-sm text-muted">{t.projects.color}</div>
              <div
                className="-ml-1.5 flex flex-wrap"
                role="group"
                aria-label={t.projects.iconColor}
              >
                {colors.map(([label, hex]) => (
                  <Pressable
                    key={hex}
                    title={t.projects.colors[label]}
                    aria-label={t.projects.colors[label]}
                    aria-pressed={color === hex}
                    onClick={() => setColor(hex)}
                    className="grid size-8 place-items-center rounded-full"
                  >
                    <span
                      style={{ "--swatch": hex }}
                      className={cn(
                        "size-4 rounded-full bg-(--swatch)",
                        color === hex && "outline outline-offset-3 outline-ink",
                      )}
                    />
                  </Pressable>
                ))}
                <label
                  title={
                    customColor ? t.projects.customColor + " " + color : t.projects.customColor
                  }
                  className="relative grid size-8 place-items-center rounded-full focus-within:outline-2 focus-within:outline-ember"
                >
                  <span
                    style={{ "--swatch": color }}
                    className={cn(
                      "size-4 rounded-full",
                      customColor
                        ? "bg-(--swatch) outline outline-offset-3 outline-ink"
                        : "bg-hues",
                    )}
                  />
                  <Input
                    type="color"
                    aria-label={t.projects.customColor}
                    variant="overlay"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                  />
                </label>
              </div>
              <SearchField
                ref={input}
                size="md"
                className="my-3"
                placeholder={t.projects.searchIcons}
                aria-label={t.projects.searchIcons}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <IconResults
                key={query}
                query={query}
                selected={name}
                select={setName}
                color={color}
              />
            </>
          ) : (
            <>
              <div
                className="grid grid-cols-10 gap-y-1"
                role="group"
                aria-label={t.projects.emojiSuggestions}
              >
                {emojiChoices.map((item) => (
                  <Pressable
                    key={item}
                    className={cn(tile, "text-lg")}
                    aria-pressed={value === item}
                    onClick={() => setEmoji(item)}
                  >
                    {item}
                  </Pressable>
                ))}
              </div>
              <label className="mt-5 block text-sm text-muted">
                {t.projects.orPaste}
                <Input
                  ref={input}
                  className="mt-2 block h-9 w-full"
                  placeholder={t.projects.paste}
                  value={emoji}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setEmoji(event.target.value)}
                  aria-invalid={!!value && !valid}
                />
              </label>
              {value && !valid && (
                <p className="mt-2 text-xs text-danger" role="alert">
                  {t.projects.singleEmoji}
                </p>
              )}
            </>
          )}
          {failed && (
            <p role="alert" className="mt-2 text-danger">
              {t.projects.iconError}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-line px-6 py-4">
          <div
            className="mr-auto flex min-w-0 items-center gap-2 text-sm text-muted"
            aria-live="polite"
          >
            {draft.kind === "phosphor" ? (
              <>
                <PhosphorMark name={name} size={19} color={color} />
                <span className="truncate">{iconLabel(name)}</span>
              </>
            ) : (
              valid && <span className="text-lg">{value}</span>
            )}
          </div>
          <Dialog.Close className={buttonVariants()}>{t.projects.cancel}</Dialog.Close>
          <Button
            variant="primary"
            disabled={saving || (tab === "Emoji" && !valid)}
            onClick={async () => {
              setSaving(true);
              if (await save(draft)) close();
              else {
                setSaving(false);
                setFailed(true);
              }
            }}
          >
            {t.projects.saveIcon}
          </Button>
        </div>
      </DialogPopup>
    </Dialog.Portal>
  );
}

function IconResults({
  query,
  selected,
  select,
  color,
}: {
  query: string;
  selected: string;
  select: (name: string) => void;
  color: string;
}) {
  const t = useMessages();
  const matches = searchIcons(query);
  const [limit, setLimit] = useState(60);
  return (
    <div
      className="h-52 min-h-24 overflow-y-auto"
      role="group"
      aria-label={t.projects.iconTabs.Icons}
    >
      <div className="grid grid-cols-10 gap-y-0.5">
        {matches.slice(0, limit).map((name) => (
          <Pressable
            key={name}
            title={iconLabel(name)}
            aria-label={iconLabel(name)}
            className={tile}
            aria-pressed={name === selected}
            onClick={() => select(name)}
          >
            <PhosphorMark name={name} size={18} color={color} />
          </Pressable>
        ))}
      </div>
      {!matches.length && (
        <p role="status" className="py-8 text-center text-muted">
          {t.projects.noIcons}
        </p>
      )}
      {matches.length > limit && (
        <Button variant="ghost" className="mt-1 w-full" onClick={() => setLimit(limit + 60)}>
          {t.projects.moreIcons}
        </Button>
      )}
    </div>
  );
}
