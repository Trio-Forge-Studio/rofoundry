import type { Project } from "@rofoundry/contracts";
import { FolderClosed } from "./icons.tsx";
import { lazy, Suspense } from "react";

const PhosphorMark = lazy(() => import("./PhosphorMark.tsx"));

export function ProjectMark({
  project: { icon },
  size = 16,
  active = false,
}: {
  project: Pick<Project, "icon">;
  size?: number;
  active?: boolean;
}) {
  if (icon.kind === "logo")
    return <img alt="" src={icon.src} width={size} height={size} className="shrink-0 rounded-xs" />;
  if (icon.kind === "emoji")
    return (
      <span
        aria-hidden
        className="grid size-(--size) shrink-0 place-items-center text-(length:--size) leading-none"
        style={{ "--size": size + "px" }}
      >
        {icon.value}
      </span>
    );

  const folder = (
    <FolderClosed aria-hidden size={size} className={active ? "text-ember" : undefined} />
  );
  if (icon.kind === "automatic") return folder;
  return (
    <Suspense fallback={folder}>
      <PhosphorMark
        name={icon.name}
        size={size}
        color={icon.color ?? (active ? "var(--color-ember)" : "currentColor")}
      />
    </Suspense>
  );
}
