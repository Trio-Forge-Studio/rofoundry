// Adapted from t3code, Copyright (c) 2026 T3 Tools Inc. (MIT). See THIRD_PARTY_NOTICES.md.
import { useMessages } from "../i18n/runtime.ts";
import { useAtomValue } from "@effect/atom-react";
import { Menu } from "@base-ui/react/menu";
import { Ellipsis, Plus, RotateCcw } from "../icons.tsx";
import { useRef, useState, type Ref } from "react";
import { pushToTalkKey, voicePreferencesAtom } from "../speech/preferences.ts";
import { isKeyAlone } from "../speech/pushToTalkKey.ts";
import { Select } from "../ui/select.tsx";
import { commandIds, type CommandId } from "./commands.ts";
import { KeyRecorder } from "./KeyRecorder.tsx";
import { buildRows, groupRows, conflictLabels, editBindings, type BindingRow } from "./rows.ts";
import { shortcutFromEvent, shortcutParts, type Shortcut, type WhenNode } from "./rules.ts";
import {
  isMac,
  resetAllBindings,
  setBindings,
  useKeybindingsSaveError,
  useOverrides,
} from "./store.ts";
import { Warning, WhenBuilder } from "./WhenBuilder.tsx";
import { Button, iconButtonVariants } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { menuItemVariants, popupVariants } from "../ui/menu.tsx";
import { SettingsGroup, SettingsPage } from "../ui/settings.tsx";

function Recorder({
  shortcut,
  label,
  onRecord,
  ref,
}: {
  shortcut: Shortcut | undefined;
  label: string;
  onRecord: (shortcut: Shortcut) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const t = useMessages().commands;
  return (
    <KeyRecorder
      ref={ref}
      parts={shortcut ? shortcutParts(shortcut, isMac, t.keys) : []}
      label={label}
      prompt={t.record}
      unassigned={t.unassigned}
      read={(event) => shortcutFromEvent(event, isMac) ?? undefined}
      onRecord={onRecord}
    />
  );
}
/** The dictation key is no command, so the rows do not know it: a shortcut on that key alone says so here. */
function useConflicts() {
  const t = useMessages().commands;
  const held = useAtomValue(voicePreferencesAtom, pushToTalkKey);
  return (labels: readonly string[], shortcut: Shortcut | undefined) =>
    shortcut && isKeyAlone(shortcut, held) ? [...labels, t.pushToTalk] : labels;
}
function Conflict({ labels }: { labels: readonly string[] }) {
  const t = useMessages().commands;
  return labels.length ? <Warning message={t.conflict(labels)} /> : null;
}
function ShortcutRow({
  row,
  onEditing,
}: {
  row: BindingRow;
  onEditing: (row: BindingRow | undefined) => void;
}) {
  const t = useMessages().commands;
  const overrides = useOverrides();
  const conflicts = useConflicts();
  const { command, index, shortcut, when } = row;
  const label = t.labels[command];
  const recorder = useRef<HTMLButtonElement>(null);
  function save(key: Shortcut, condition: WhenNode | undefined) {
    const value = { shortcut: key, when: condition };
    setBindings(
      command,
      editBindings(
        overrides,
        command,
        shortcut ? { type: "replace", index, value } : { type: "append", value },
        isMac,
      ),
    );
  }
  return (
    <li className="flex items-center gap-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="font-semibold">{label}</strong>
          {row.custom && (
            <span className="rounded-xs border border-ember/25 bg-ember/10 px-1.5 text-2xs leading-4.5 font-medium text-ember">
              {t.custom}
            </span>
          )}
        </div>
        {shortcut && (
          <WhenBuilder
            value={when}
            onOpenChange={(open) => onEditing(open ? row : undefined)}
            onChange={(next) => save(shortcut, next)}
          />
        )}
      </div>
      <Conflict labels={conflicts(row.conflicts, shortcut)} />
      <div className="flex max-w-[43%]">
        <Recorder
          ref={recorder}
          shortcut={shortcut}
          label={label}
          onRecord={(next) => save(next, when)}
        />
      </div>
      <Menu.Root>
        <Menu.Trigger className={iconButtonVariants()} aria-label={t.actions(label)}>
          <Ellipsis size={16} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={5} className="z-50">
            <Menu.Popup
              className={popupVariants()}
              finalFocus={() =>
                recorder.current?.hasAttribute("data-keybinding-capture") ? recorder.current : true
              }
            >
              <Menu.Item className={menuItemVariants()} onClick={() => recorder.current?.click()}>
                {t.change}
              </Menu.Item>
              <Menu.Item
                className={menuItemVariants()}
                disabled={!shortcut}
                onClick={() =>
                  setBindings(
                    command,
                    editBindings(overrides, command, { type: "remove", index }, isMac),
                  )
                }
              >
                {t.remove}
              </Menu.Item>
              <Menu.Item
                className={menuItemVariants()}
                disabled={!overrides[command]}
                onClick={() => setBindings(command, undefined)}
              >
                {t.reset}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </li>
  );
}

function Draft({ rows, close }: { rows: readonly BindingRow[]; close: () => void }) {
  const { commands: t, tag } = useMessages();
  const overrides = useOverrides();
  const conflicts = useConflicts();
  const options = commandIds
    .map((value) => ({ value, label: t.labels[value] }))
    .toSorted((a, b) => a.label.localeCompare(b.label, tag));
  const [command, setCommand] = useState<CommandId>("commandPalette.toggle");
  const [shortcut, setShortcut] = useState<Shortcut>();
  const [when, setWhen] = useState<WhenNode>();
  const value = shortcut && { shortcut, when };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel/45 p-3">
      <div className="min-w-0 flex-1 basis-52">
        <Select label={t.command} items={options} value={command} onValueChange={setCommand} />
        <WhenBuilder value={when} onChange={setWhen} />
      </div>
      {value && <Conflict labels={conflicts(conflictLabels(rows, command, value, t), shortcut)} />}
      <Recorder shortcut={shortcut} label={t.newShortcut} onRecord={setShortcut} />
      <Button
        variant="primary"
        disabled={!value}
        onClick={() => {
          if (!value) return;
          setBindings(command, editBindings(overrides, command, { type: "append", value }, isMac));
          close();
        }}
      >
        {t.save}
      </Button>
      <Button onClick={close}>{t.cancel}</Button>
    </div>
  );
}

export function KeyboardSettings() {
  const t = useMessages().commands;
  const overrides = useOverrides();
  const error = useKeybindingsSaveError();
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<"add" | "reset">();
  const rows = buildRows(overrides, isMac, t);
  const [editing, setEditing] = useState<BindingRow>();
  const groups = groupRows(rows, search, isMac, editing, t);
  const close = () => setAction(undefined);
  return (
    <SettingsPage dense>
      <div className="space-y-5">
        {error && (
          <p role="alert" className="text-danger">
            {t.storageError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            className="h-8 basis-48"
            placeholder={t.searchShortcuts}
            aria-label={t.searchShortcuts}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Button disabled={!!action} onClick={() => setAction("add")}>
            <Plus size={14} />
            {t.add}
          </Button>
          <Button
            disabled={!!action || !Object.keys(overrides).length}
            onClick={() => setAction("reset")}
          >
            <RotateCcw size={13} />
            {t.resetAll}
          </Button>
        </div>
        {action === "reset" && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
            <span className="mr-auto">{t.resetQuestion}</span>
            <Button
              variant="secondary-danger"
              onClick={() => {
                resetAllBindings();
                close();
              }}
            >
              {t.confirm}
            </Button>
            <Button onClick={close}>{t.cancel}</Button>
          </div>
        )}
        {action === "add" && <Draft rows={rows} close={close} />}
        {!groups.size && <p className="text-muted">{t.emptyShortcuts}</p>}
        {Array.from(groups, ([group, items]) => (
          <section key={group}>
            <h3 className="mb-2 font-semibold">{group}</h3>
            <SettingsGroup>
              <ul className="divide-y divide-line">
                {items.map((row) => (
                  <ShortcutRow
                    key={row.command + ":" + row.index}
                    row={row}
                    onEditing={setEditing}
                  />
                ))}
              </ul>
            </SettingsGroup>
          </section>
        ))}
      </div>
    </SettingsPage>
  );
}
