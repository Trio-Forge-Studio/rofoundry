import { useMessages } from "./i18n/runtime.ts";
import { Combobox } from "@base-ui/react/combobox";
import { ContextMenu } from "@base-ui/react/context-menu";
import { Dialog } from "@base-ui/react/dialog";
import { validGameName } from "@rofoundry/contracts";
import type { NewProject, Project, ProjectId } from "@rofoundry/contracts";
import { Box, FolderOpen, Plus, Search } from "./icons.tsx";
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { appInfoAtom, setupStepAtom } from "./atoms.ts";
import { ProjectMark } from "./ProjectMark.tsx";
import type { ProjectTabs } from "./projectTabs.ts";
import { Button, buttonVariants } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Backdrop, DialogClose, DialogPopup } from "./ui/dialog.tsx";
import { Input, inputVariants } from "./ui/input.tsx";
import { menuItemVariants, popupVariants } from "./ui/menu.tsx";
import { Row } from "./ui/row.tsx";

interface ModalProps {
  readonly open: boolean;
  readonly dismiss: () => void;
}

export function Modal({
  open,
  dismiss,
  title,
  icon,
  children,
  busy,
  wide,
  nested,
}: ModalProps & {
  readonly title: string;
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly busy?: boolean;
  readonly wide?: boolean;
  /** Opened from another dialog, which it covers. */
  readonly nested?: boolean;
}) {
  const t = useMessages().workspace;

  const panel = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) dismiss();
      }}
    >
      <Dialog.Portal>
        <Backdrop forceRender={!!nested} />
        <DialogPopup
          size={wide ? "md" : "sm"}
          ref={panel}
          initialFocus={() => panel.current?.querySelector("input") ?? true}
        >
          <div className="flex items-center gap-2.5 border-b border-line px-5 py-3">
            <span className="text-muted">{icon}</span>
            <Dialog.Title className="font-semibold">{title}</Dialog.Title>
            <DialogClose label={t.close} className="ml-auto" disabled={busy} />
          </div>
          {children}
        </DialogPopup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const projectRowHeight = 54;
const overscan = 3;

function ProjectList({
  children,
  list,
  first,
  setFirst,
  highlighted,
}: {
  readonly children: (project: Project, position?: Combobox.Item.Props) => ReactNode;
  readonly list: RefObject<HTMLDivElement | null> | null;
  readonly first: number;
  readonly setFirst: (index: number) => void;
  readonly highlighted: number;
}) {
  const projects = Combobox.useFilteredItems<Project>();
  const [visible, setVisible] = useState(0);
  useLayoutEffect(() => {
    const view = list?.current;
    if (!view) return undefined;
    const measure = () => setVisible(Math.ceil(view.clientHeight / projectRowHeight));
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(view);
    return () => resize.disconnect();
  }, [list]);

  const className = "mx-2 my-3 max-h-[45vh] overflow-y-auto";
  if (!list) {
    return (
      <Combobox.List className={className}>{(project: Project) => children(project)}</Combobox.List>
    );
  }

  const start = Math.max(0, first - overscan);
  const end = Math.min(projects.length, first + visible + overscan);
  const indices = Array.from({ length: end - start }, (_, offset) => start + offset);
  if (highlighted >= 0 && highlighted < start) indices.unshift(highlighted);
  if (highlighted >= end && highlighted < projects.length) indices.push(highlighted);

  return (
    <Combobox.List
      ref={list}
      className={className}
      onScroll={(event) => setFirst(Math.floor(event.currentTarget.scrollTop / projectRowHeight))}
    >
      <div
        className="relative h-(--list-height)"
        style={{ "--list-height": `${projects.length * projectRowHeight}px` }}
      >
        {indices.map((index) => {
          const project = projects[index];
          if (!project) return null;
          return children(project, {
            index,
            "aria-posinset": index + 1,
            "aria-setsize": projects.length,
            style: {
              "--row-top": `${index * projectRowHeight}px`,
              "--row-height": `${projectRowHeight}px`,
            },
          });
        })}
      </div>
    </Combobox.List>
  );
}

type FolderActions = (
  project: Project,
) => readonly { label: string; danger?: boolean; run: () => void }[];
export function FolderMenu({ actions }: { actions: ReturnType<FolderActions> }) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Positioner className="isolate z-50">
        <ContextMenu.Popup className={popupVariants()}>
          {actions.map((item) => (
            <ContextMenu.Item
              key={item.label}
              className={menuItemVariants({ tone: item.danger ? "danger" : "neutral" })}
              onClick={item.run}
            >
              {item.label}
            </ContextMenu.Item>
          ))}
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  );
}
export function ProjectSwitcher({
  actions,
  open,
  dismiss,
  projects,
  tabs,
  select,
  create,
  existing,
}: ModalProps & {
  readonly projects: readonly Project[];
  readonly tabs: ProjectTabs;
  existing: () => void;
  actions: FolderActions;
  readonly select: (id: ProjectId) => void;
  readonly create: (() => void) | undefined;
}) {
  const t = useMessages().workspace;

  const virtualized = projects.length > 20;
  const items = useMemo(() => projects.toReversed(), [projects]);
  const list = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(0);
  const [highlighted, setHighlighted] = useState(-1);
  const reveal = (index: number) => {
    const view = list.current;
    if (!view) return;
    const top = index * projectRowHeight;
    const bottom = top + projectRowHeight;
    if (top < view.scrollTop) view.scrollTop = top;
    else if (bottom > view.scrollTop + view.clientHeight)
      view.scrollTop = bottom - view.clientHeight;
    setFirst(Math.floor(view.scrollTop / projectRowHeight));
  };
  return (
    <Modal open={open} dismiss={dismiss} title={t.projects} icon={<FolderOpen size={17} />} wide>
      {projects.length ? (
        <Combobox.Root<Project>
          items={items}
          inline
          open
          autoHighlight
          virtualized={virtualized}
          onItemHighlighted={
            virtualized
              ? (_, { index, reason }) => {
                  setHighlighted(index);
                  if (reason === "keyboard" && index >= 0) reveal(index);
                }
              : undefined
          }
          onInputValueChange={virtualized ? () => reveal(0) : undefined}
          itemToStringLabel={(item) => item.name}
          filter={(item, query) => {
            const term = query.trim().toLowerCase();
            return (
              item.name.toLowerCase().includes(term) || item.folder.toLowerCase().includes(term)
            );
          }}
          onValueChange={(item) => {
            if (item) select(item.id);
          }}
        >
          <div className="relative mx-4 mt-4">
            <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <Combobox.Input
              autoFocus
              className={cn(inputVariants(), "w-full pl-9")}
              placeholder={t.searchHint}
              aria-label={t.search}
            />
          </div>
          <Combobox.Empty className="p-6 text-center text-muted empty:hidden">
            {t.noMatch}
          </Combobox.Empty>
          <ProjectList
            list={virtualized ? list : null}
            first={first}
            setFirst={setFirst}
            highlighted={highlighted}
          >
            {(project, position) => (
              <ContextMenu.Root key={project.id}>
                <ContextMenu.Trigger
                  render={
                    <Combobox.Item
                      {...position}
                      value={project}
                      title={project.folder}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 data-highlighted:bg-raised",
                        position && "absolute inset-x-0 top-(--row-top) h-(--row-height)",
                      )}
                    />
                  }
                >
                  <ProjectMark project={project} active={project.id === tabs.active} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{project.name}</div>
                    <div className="mt-0.5 truncate font-mono text-xs text-muted">
                      {project.folder}
                    </div>
                  </div>
                  {project.id === tabs.active ? (
                    <span className="text-xs text-ember">{t.active}</span>
                  ) : (
                    tabs.open.includes(project.id) && (
                      <span className="text-xs text-muted">{t.opened}</span>
                    )
                  )}
                </ContextMenu.Trigger>
                <FolderMenu actions={actions(project)} />
              </ContextMenu.Root>
            )}
          </ProjectList>
        </Combobox.Root>
      ) : (
        <p className="p-8 text-center text-muted">{t.noProjects}</p>
      )}
      <div className="border-t border-line p-2">
        <Row onClick={existing}>
          <FolderOpen size={16} />
          {t.existingGame}
        </Row>
        <Row tone="ink" disabled={!create} onClick={create}>
          <Plus size={16} />
          {t.newProject}
        </Row>
      </div>
    </Modal>
  );
}

interface ProjectFormProps {
  chosenFolder: string;
  parent: string | undefined;
  pending: boolean;
  cancel: () => void;
  failure: string;
  existing: (path?: string) => void;
  register: (folder: string) => void;
  attaching: boolean;
  attachError: string;

  readonly dismiss: () => void;
  readonly initial: NewProject | undefined;
  readonly submit: (input: NewProject) => void;
}

function ProjectForm({
  chosenFolder,
  dismiss,
  initial,
  submit,
  parent,
  pending,
  cancel,
  failure,
  existing,
  register,
  attaching,
  attachError,
  dialog,
}: ProjectFormProps & { dialog: string }) {
  const t = useMessages().workspace;

  const [name, setName] = useState(initial?.name ?? "");
  const info = useAtomValue(appInfoAtom);
  const step = useAtomValue(setupStepAtom);
  const linux = AsyncResult.isSuccess(info) ? info.value.linuxProjects : undefined;
  const opening = dialog !== "new";
  const [folder, setFolder] = useState(opening ? chosenFolder : (initial?.parentFolder ?? parent));
  const [edited, setEdited] = useState(false);
  const invalid = !opening && !!name && !validGameName(name);
  const error = opening ? attachError : failure;
  const parentFolder = folder ?? linux ?? "";
  const valid = Boolean(
    (opening || validGameName(name)) && parentFolder.trim() && !pending && !attaching,
  );
  const destination =
    parentFolder.trim().replace(/[\\/]+$/, "") + (linux ? "/" : "\\") + name.trim();
  return (
    <Modal
      open
      dismiss={dismiss}
      busy={pending || attaching}
      title={opening ? (dialog === "locate" ? t.locate : t.existingGame) : t.newProject}
      icon={<Box size={17} />}
    >
      <form
        className="p-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          setEdited(false);
          if (opening) register(parentFolder.trim());
          else submit({ name: name.trim(), parentFolder: parentFolder.trim() });
        }}
      >
        {pending ? (
          <div role="status" className="space-y-4">
            <h2 className="font-semibold">{t.preparing(name)}</h2>
            <progress className="w-full accent-ember" />
            <p>{t.steps[step]}</p>
            <p className="text-muted">{t.setupHint}</p>
            <div className="flex justify-end gap-2">
              <Button type="button" disabled={step === "committing"} onClick={cancel}>
                {t.cancel}
              </Button>
              <Button type="button" variant="primary" onClick={dismiss}>
                {t.background}
              </Button>
            </div>
          </div>
        ) : (
          <fieldset disabled={attaching} className="space-y-4" onChange={() => setEdited(true)}>
            {!opening && (
              <>
                <label className="block">
                  {t.gameName}
                  <Input
                    className="mt-2 block w-full"
                    required
                    name="name"
                    aria-invalid={invalid}
                    aria-describedby={invalid ? "project-name-error" : undefined}
                    maxLength={255}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t.gameHint}
                  />
                </label>
                {invalid && (
                  <p id="project-name-error" role="alert" className="text-sm text-danger">
                    <span className="block font-mono wrap-anywhere">
                      {Array.from(name).map((letter, i) =>
                        /[<>:"/\\|?*\p{Cc}]/u.test(letter) ||
                        (letter === "." && i === name.trimEnd().length - 1) ? (
                          <u key={name.slice(0, i + 1)}>{letter}</u>
                        ) : (
                          letter
                        ),
                      )}
                    </span>
                    {t.invalidGame} {' < > : " / \\ | ? *'}
                  </p>
                )}
              </>
            )}
            <div>
              <label htmlFor="folder">
                {opening ? t.choose : linux ? t.linuxFolder : t.folder}
              </label>
              <div className="mt-2 flex gap-2">
                <Input
                  id="folder"
                  name="parentFolder"
                  required
                  value={parentFolder}
                  onChange={(e) => setFolder(e.target.value)}
                  placeholder={t.choose}
                />
                {AsyncResult.isSuccess(info) && !linux && (
                  <Button
                    type="button"
                    onClick={async () => {
                      const path = await window.rofoundry.chooseFolder();
                      if (path) {
                        setEdited(true);
                        setFolder(path);
                      }
                    }}
                  >
                    <FolderOpen size={15} />
                    {t.browse}
                  </Button>
                )}
              </div>
            </div>
            <p className="text-sm text-muted">{opening ? t.trustedGame : t.starter}</p>
            {valid && !opening && <p className="font-mono text-xs wrap-anywhere">{destination}</p>}
            {error && !edited && (
              <div role="alert" className="text-sm text-danger">
                {error}
                {error === t.taken && (
                  <Button type="button" className="ml-2" onClick={() => existing(destination)}>
                    {t.existingGame}
                  </Button>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Dialog.Close className={buttonVariants()}>{t.cancel}</Dialog.Close>
              <Button type="submit" variant="primary" disabled={!valid}>
                {opening ? t.open : t.create}
              </Button>
            </div>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

export function ProjectDialogs({
  actions,
  dialog,
  dismiss,
  projects,
  tabs,
  open,
  create,
  ...form
}: ProjectFormProps & {
  actions: FolderActions;
  readonly dialog: "projects" | "new" | "existing" | "locate";
  readonly projects: readonly Project[];
  readonly tabs: ProjectTabs;
  readonly open: (id: ProjectId) => void;
  readonly create: (() => void) | undefined;
}) {
  if (dialog === "projects")
    return (
      <ProjectSwitcher
        open
        dismiss={dismiss}
        projects={projects}
        tabs={tabs}
        select={open}
        existing={() => form.existing()}
        actions={actions}
        create={create}
      />
    );
  return <ProjectForm dialog={dialog} key={dialog} dismiss={dismiss} {...form} />;
}
