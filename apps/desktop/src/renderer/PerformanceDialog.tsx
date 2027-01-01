import { useAtom, useAtomValue } from "@effect/atom-react";
import type { Project, ResourcePreset } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Gauge, Leaf, LoaderCircle, SlidersHorizontal, Zap } from "./icons.tsx";
import { useState, type ReactNode } from "react";
import { Anvil } from "./Anvil.tsx";
import { resourcePresetAtom, resourcesAtom, setResourcePresetAtom } from "./atoms.ts";
import { Modal } from "./Dialogs.tsx";
import { useMessages } from "./i18n/runtime.ts";
import { ProjectMark } from "./ProjectMark.tsx";
import { PauseButton, PauseError } from "./ProjectPause.tsx";
import { cn } from "./ui/cn.ts";
import { Segment, SegmentItem } from "./ui/segment.tsx";

const presets = [
  { id: "automatic", Icon: SlidersHorizontal },
  { id: "economy", Icon: Leaf },
  { id: "performance", Icon: Zap },
] as const satisfies readonly { id: ResourcePreset; Icon: typeof Gauge }[];

interface Load {
  readonly cpu: number;
  readonly memoryBytes: number;
}

function useUnits() {
  const { performance: t, tag } = useMessages();
  const size = (bytes: number) =>
    (bytes / 1024 ** 3).toLocaleString(tag, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  return {
    percent: (share: number) => t.percent(Math.round(share * 100).toLocaleString(tag)),
    gib: (bytes: number) => t.gib(size(bytes)),
    used: (bytes: number, total: number) => t.used(size(bytes), size(total)),
  };
}

function Presets() {
  const t = useMessages().performance;
  const saved = useAtomValue(resourcePresetAtom);
  const [request, choose] = useAtom(setResourcePresetAtom);
  const current = AsyncResult.isSuccess(saved) ? saved.value : undefined;
  return (
    <>
      <Segment size="md" aria-label={t.preset} className="flex">
        {presets.map(({ id, Icon }) => (
          <SegmentItem
            key={id}
            className="flex-1"
            aria-pressed={id === current}
            onClick={() => choose(id)}
          >
            <Icon size={15} /> {t.presets[id]}
          </SegmentItem>
        ))}
      </Segment>
      {AsyncResult.isFailure(request) && !request.waiting && (
        <p role="alert" className="text-danger">
          {t.presetFailed}
        </p>
      )}
    </>
  );
}

function Meter({ label, share, text }: { label: string; share: number; text: string }) {
  const [high, setHigh] = useState(share > 0.9);
  // A whole percent, so a change too small to see starts no animation.
  const percent = Math.round(share * 100);
  // The gap keeps the color steady while the load moves around the limit.
  if (high ? share < 0.85 : share > 0.9) setHigh(!high);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={text}
      className="space-y-2"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted">{label}</span>
        <span className="font-medium tabular-nums">{text}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-raised">
        {/* Moves instead of changing width, so the compositor animates it without layout or paint. */}
        <div
          className={cn(
            "h-full translate-x-(--shift) rounded-full motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out",
            high ? "bg-danger" : "bg-ember",
          )}
          style={{ "--shift": percent - 100 + "%" }}
        />
      </div>
    </div>
  );
}

function Row({
  children,
  load,
  action,
  nested,
}: {
  children: ReactNode;
  load: Load | undefined;
  action?: ReactNode;
  nested?: boolean;
}) {
  const { percent, gib } = useUnits();
  return (
    <tr className={nested ? "text-muted" : "border-t border-line"}>
      <td className={nested ? "truncate pb-2 pl-6" : "truncate py-2"}>{children}</td>
      <td className={nested ? "pb-2" : undefined}>{load && percent(load.cpu)}</td>
      <td className={nested ? "pb-2" : undefined}>{load && gib(load.memoryBytes)}</td>
      <td>{action}</td>
    </tr>
  );
}

const sum = (loads: readonly Load[]): Load | undefined =>
  loads.length
    ? {
        cpu: loads.reduce((total, { cpu }) => total + cpu, 0),
        memoryBytes: loads.reduce((total, { memoryBytes }) => total + memoryBytes, 0),
      }
    : undefined;

function Activity({ projects }: { projects: readonly Project[] }) {
  const t = useMessages().performance;
  const { percent, used } = useUnits();
  const state = useAtomValue(resourcesAtom);
  if (AsyncResult.isFailure(state))
    return (
      <p role="alert" className="text-danger">
        {t.failed}
      </p>
    );
  if (!AsyncResult.isSuccess(state))
    return (
      <div className="grid h-40 place-items-center text-muted">
        <LoaderCircle size={20} className="motion-safe:animate-spin" />
      </div>
    );
  const { computer, app, threads } = state.value;
  const shown = projects
    .map((project) => ({
      project,
      threads: threads.filter(({ projectId }) => projectId === project.id),
    }))
    .filter(({ project, threads: running }) => project.paused || running.length);
  return (
    <>
      <div className="grid grid-cols-2 gap-6">
        <Meter label={t.cpu} share={computer.cpu} text={percent(computer.cpu)} />
        <Meter
          label={t.memory}
          share={computer.memoryBytes / computer.totalBytes}
          text={used(computer.memoryBytes, computer.totalBytes)}
        />
      </div>
      {/* The last row reaches the dialog's edge, so its padding centers it below the line. */}
      <table className="-mb-5 w-full table-fixed text-sm tabular-nums [&_:is(td,th):not(:first-child)]:text-right [&>tbody:last-child_td]:py-3.5">
        <thead className="text-xs text-muted [&_th]:pb-2 [&_th]:font-normal">
          <tr>
            <th className="text-left">
              <span className="sr-only">{t.name}</span>
            </th>
            <th className="w-24">{t.cpu}</th>
            <th className="w-24">{t.memory}</th>
            <th className="w-10" />
          </tr>
        </thead>
        {shown.map(({ project, threads: running }) => (
          <tbody key={project.id}>
            <Row
              load={sum(running)}
              action={
                <span className="flex justify-end">
                  <PauseButton project={project} compact />
                </span>
              }
            >
              <span className="flex items-center gap-2 font-medium">
                <ProjectMark project={project} />
                <span className="truncate">{project.name}</span>
              </span>
            </Row>
            {running.map((thread) => (
              <Row key={thread.threadId} load={thread} nested>
                {thread.title}
              </Row>
            ))}
          </tbody>
        ))}
        <tbody>
          <Row load={app}>
            <span className="flex items-center gap-2 font-medium">
              <Anvil dev={import.meta.env.DEV} size={16} /> Rofoundry
            </span>
          </Row>
        </tbody>
      </table>
    </>
  );
}

export function PerformanceDialog({
  projects,
  dismiss,
}: {
  readonly projects: readonly Project[];
  readonly dismiss: () => void;
}) {
  const t = useMessages().performance;
  return (
    <Modal open wide title={t.title} icon={<Gauge size={17} />} dismiss={dismiss}>
      {projects.map((project) => (
        <PauseError key={project.id} project={project} />
      ))}
      <div className="space-y-5 p-5">
        <Presets />
        <Activity projects={projects} />
      </div>
    </Modal>
  );
}
