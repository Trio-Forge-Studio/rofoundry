import type { Messages } from "../i18n/runtime.ts";
import type { ProjectView } from "../projectViews.tsx";
import type { Binding } from "./rules.ts";

interface Command {
  readonly group: string;
  readonly defaults: readonly Binding[];
  readonly repeat?: boolean;
}

export const commands = {
  "commandPalette.toggle": {
    group: "navigation",
    defaults: [{ key: "mod+k", when: "paletteOpen || !dialogOpen" }],
  },
  "settings.open": {
    group: "navigation",
    defaults: [{ key: "ctrl+,", when: "!dialogOpen" }],
  },
  "usage.open": {
    group: "navigation",
    defaults: [{ key: "ctrl+shift+u", when: "!dialogOpen" }],
  },
  "performance.open": { group: "navigation", defaults: [] },
  "projects.switch": {
    group: "projects",
    defaults: [{ key: "ctrl+p", when: "!dialogOpen" }],
  },
  "project.new": {
    group: "projects",
    defaults: [{ key: "ctrl+n", when: "!dialogOpen" }],
  },
  "project.settings": { group: "projects", defaults: [] },
  "tab.close": {
    group: "tabs",
    defaults: [{ key: "ctrl+w", when: "projectOpen && !dialogOpen" }],
  },
  "tab.next": {
    group: "tabs",
    defaults: [{ key: "ctrl+tab", when: "projectOpen && !dialogOpen" }],
    repeat: true,
  },
  "tab.previous": {
    group: "tabs",
    defaults: [{ key: "ctrl+shift+tab", when: "projectOpen && !dialogOpen" }],
    repeat: true,
  },
  "thread.new": {
    group: "threads",
    defaults: [{ key: "ctrl+t", when: "projectOpen && !dialogOpen" }],
  },
  "thread.next": {
    group: "threads",
    defaults: [{ key: "alt+arrowdown", when: "projectOpen && !dialogOpen" }],
    repeat: true,
  },
  "thread.previous": {
    group: "threads",
    defaults: [{ key: "alt+arrowup", when: "projectOpen && !dialogOpen" }],
    repeat: true,
  },
  "composer.sendAlternate": {
    group: "composer",
    defaults: [{ key: "mod+enter", when: "composerFocus" }],
  },
  "composer.pickModel": {
    group: "composer",
    defaults: [{ key: "mod+shift+m", when: "projectOpen && (modelPickerOpen || !dialogOpen)" }],
  },
  "view.agents": { group: "views", defaults: [] },
  "view.assets": { group: "views", defaults: [] },
  "view.game": { group: "views", defaults: [] },
} as const satisfies Record<string, Command> & Record<`view.${ProjectView}`, Command>;
export type CommandId = keyof typeof commands;
export const commandIds = Object.keys(commands).filter((id): id is CommandId =>
  Object.hasOwn(commands, id),
);

export type ContextKey = keyof Messages["commands"]["context"];
export type ShortcutContext = Partial<Record<ContextKey, boolean>>;
