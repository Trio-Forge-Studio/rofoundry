import { useMessages } from "../i18n/runtime.ts";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { Project, Thread, ThreadId } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  GitBranch,
  Box,
  Boxes,
  Gamepad2,
  Network,
  RefreshCw,
  ArrowUpRight,
  Pencil,
  MessageSquare,
  Maximize,
  Minus,
  Plus,
  Search,
  X,
} from "../icons.tsx";
import { useEffect, useMemo } from "react";
import { runtime, Session } from "../atoms.ts";
import { Select } from "../ui/select.tsx";
import { useProjectCheckout } from "./useProjectCheckout.ts";
import { FeatureMap } from "./FeatureMap.tsx";
import "./feature-map.css";

export function ProjectMap({
  project,
  ask,
}: {
  project: Project;
  ask?: (text: string, thread?: Thread) => void;
}) {
  const t = useMessages();
  const { thread, threads, select } = useProjectCheckout(project.id);
  const projectId = project.id;
  const threadId = thread?.id;
  const source = useMemo(
    () =>
      runtime.atom(
        Session.use(({ client }) =>
          client.gameMap(threadId === undefined ? { projectId } : { projectId, threadId }),
        ),
      ),
    [projectId, threadId],
  );
  const result = useAtomValue(source);
  const refresh = useAtomRefresh(source);
  useEffect(() => {
    if (result.waiting) return undefined;
    const timer = window.setTimeout(refresh, 6_000);
    return () => window.clearTimeout(timer);
  }, [refresh, result]);

  const map = AsyncResult.isSuccess(result) ? result.value : undefined;
  return (
    <section aria-label={t.projects.gameMap} className="feature-map">
      <div className="map-checkout map-surface">
        <GitBranch size={15} aria-hidden />
        <Select<ThreadId | "project">
          variant="ghost"
          label={t.projects.checkout}
          value={threadId ?? "project"}
          items={[
            { value: "project", label: t.projects.project },
            ...threads.map(({ id, title }) => ({ value: id, label: title })),
          ]}
          onValueChange={select}
        />
        <button
          type="button"
          className="map-icon"
          title={t.projects.refreshMap}
          aria-label={t.projects.refreshMap}
          disabled={result.waiting}
          onClick={refresh}
        >
          <RefreshCw size={15} aria-hidden />
        </button>
      </div>
      {map?.incomplete && (
        <p className="map-notice map-surface" role="status">
          {t.projects.incomplete}
        </p>
      )}
      {map?.features.length ? (
        <FeatureMap
          nodeIcons={{ feature: Box, group: Boxes, game: Gamepad2 }}
          controls={{
            Pencil,
            MessageSquare,
            ArrowUpRight,
            Maximize,
            Minus,
            Network,
            Plus,
            Search,
            X,
          }}
          key={threadId ?? projectId}
          name={project.name}
          map={map}
          t={t}
          actions={
            ask && [
              {
                label: t.workspace.askFeature,
                run: (name) =>
                  ask(
                    t.workspace.askPrompt + " " + name + " · " + (thread?.title ?? project.name),
                    thread,
                  ),
              },
              {
                label: t.workspace.changeFeature,
                run: (name) =>
                  ask(
                    t.workspace.changePrompt +
                      " " +
                      name +
                      " · " +
                      (thread?.title ?? project.name) +
                      "\n",
                    thread,
                  ),
              },
            ]
          }
        />
      ) : (
        <div className="map-empty" role={AsyncResult.isFailure(result) ? "alert" : "status"}>
          <Network size={32} aria-hidden />
          {map ? (
            <>
              <h2>{t.projects.emptyMap}</h2>
              <p>{t.projects.emptyMapHint}</p>
            </>
          ) : AsyncResult.isFailure(result) ? (
            t.projects.mapError
          ) : (
            t.projects.loadingMap
          )}
        </div>
      )}
    </section>
  );
}
