import { useMessages } from "./i18n/runtime.ts";
import { Dialog } from "@base-ui/react/dialog";
import { useAtomRefresh, useAtomSet } from "@effect/atom-react";
import {
  ProjectIcon,
  projectModel,
  projectNameLimit,
  type Project,
  type ProjectId,
} from "@rofoundry/contracts";

import * as Schema from "effect/Schema";
import * as Exit from "effect/Exit";
import * as Cause from "effect/Cause";
import { Trash2 } from "./icons.tsx";
import { lazy, Suspense, useState, useRef } from "react";
import { projectsAtom, projectUpdates } from "./atoms.ts";
import { imageTypes, logoImage } from "./logoImage.ts";
import { ModelSetting } from "./ModelSetting.tsx";
import { ProjectMark } from "./ProjectMark.tsx";
import { Select } from "./ui/select.tsx";
import { ApiKeys } from "./ApiKeys.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import { SettingsGroup, SettingsPage, SettingsRow } from "./ui/settings.tsx";

const ProjectIconDialog = lazy(() => import("./ProjectIconDialog.tsx"));

export function ProjectPreferences({
  projects,
  active,
  deleteProject,
}: {
  projects: readonly Project[];
  active: ProjectId | undefined;
  deleteProject: (id: ProjectId) => void;
}) {
  const t = useMessages();
  const [selected, select] = useState(active);
  const project = projects.find((p) => p.id === selected) ?? projects.at(-1);
  if (!project)
    return (
      <SettingsPage>
        <p className="text-muted">{t.projects.empty}</p>
      </SettingsPage>
    );
  return (
    <SettingsPage narrow>
      {projects.length > 1 && (
        <div className="mb-4 flex items-center gap-2">
          <Select
            label={t.projects.project}
            value={project.id}
            onValueChange={select}
            items={projects.toReversed().map((p) => ({
              value: p.id,
              label: (
                <span title={p.folder} className="flex items-center gap-2 text-ink">
                  <ProjectMark project={p} />
                  <span className="truncate">{p.name}</span>
                </span>
              ),
            }))}
          />
        </div>
      )}
      <ProjectForm key={project.id} project={project} />
      <Button
        type="button"
        variant="secondary-danger"
        className="mt-7"
        aria-haspopup="dialog"
        onClick={() => deleteProject(project.id)}
      >
        <Trash2 size={15} />
        {t.projects.deletion.open}
      </Button>
    </SettingsPage>
  );
}

function ProjectForm({ project }: { project: Project }) {
  const t = useMessages();
  const fields = projectUpdates(project.id);
  const rename = useAtomSet(fields.name, { mode: "promiseExit" });
  const setIcon = useAtomSet(fields.icon, { mode: "promiseExit" });
  const setModel = useAtomSet(fields.defaultModel, { mode: "promiseExit" });
  const refresh = useAtomRefresh(projectsAtom);
  const [name, setName] = useState(project.name);
  const [error, setError] = useState("");

  const save = async (update: Promise<Exit.Exit<void, unknown>>) => {
    setError("");
    const result = await update;
    if (Exit.isFailure(result)) {
      const reason = Cause.squash(result.cause);
      setError(reason instanceof Error ? reason.message : t.projects.settingsError);
      return false;
    }
    refresh();
    return true;
  };

  return (
    <>
      <SettingsGroup>
        <SettingsRow>
          <label htmlFor="project-name" className="font-semibold" title={project.folder}>
            {t.projects.name}
          </label>
          <Input
            size="sm"
            className="h-8 max-w-64"
            id="project-name"
            value={name}
            maxLength={projectNameLimit}
            onChange={(event) => setName(event.target.value)}
            onBlur={async (event) => {
              const trimmed = event.currentTarget.value.trim();
              setName(trimmed || project.name);
              if (!trimmed) setError(t.projects.nameRequired);
              else if (trimmed !== project.name && !(await save(rename(trimmed))))
                setName(project.name);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape" && name !== project.name) {
                event.stopPropagation();
                setName(project.name);
              }
            }}
          />
        </SettingsRow>
        <IconPicker project={project} save={(icon) => save(setIcon(icon))} onError={setError} />
      </SettingsGroup>
      <SettingsGroup className="mt-3">
        <SettingsRow wrap title={t.projects.model}>
          <ModelSetting
            scope="project"
            value={projectModel(project)}
            onChange={(choice) => void save(setModel(choice ?? null))}
          />
        </SettingsRow>
      </SettingsGroup>
      {error && (
        <p role="alert" className="mt-4 text-danger">
          {error}
        </p>
      )}
      <ApiKeys projectId={project.id} />
    </>
  );
}

function IconPicker({
  project,
  save,
  onError,
}: {
  project: Project;
  save: (icon: ProjectIcon) => Promise<boolean>;
  onError: (message: string) => void;
}) {
  const t = useMessages();
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const icon = project.icon;
  return (
    <SettingsRow wrap title={t.projects.icon}>
      <div className="flex items-center gap-2">
        <ProjectMark project={project} size={24} active />
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger className={buttonVariants()} disabled={importing}>
            {t.projects.chooseIcon}
          </Dialog.Trigger>
          {open && (
            <Suspense fallback={null}>
              <ProjectIconDialog icon={icon} save={save} close={() => setOpen(false)} />
            </Suspense>
          )}
        </Dialog.Root>
        <Button disabled={importing} onClick={() => file.current?.click()}>
          {t.projects.chooseFile}
        </Button>
        {icon.kind !== "automatic" && (
          <Button
            variant="ghost"
            disabled={importing}
            onClick={() => void save({ kind: "automatic" })}
          >
            {t.projects.reset}
          </Button>
        )}
        <Input
          hidden
          ref={file}
          type="file"
          aria-label={t.projects.importLogo}
          accept={imageTypes.join(",")}
          onChange={async (event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (!picked) return;
            setImporting(true);
            try {
              const src = await logoImage(picked);
              await save(Schema.decodeSync(ProjectIcon)({ kind: "logo", src }));
            } catch {
              onError(t.projects.logoError);
            }
            setImporting(false);
          }}
        />
      </div>
    </SettingsRow>
  );
}
