/**
 * The gateway tools that only read this project. An agent runs them side by side and without
 * approval, as it does its own Read and Grep. A tool that opens Studio, runs a script or calls
 * another service does not belong here.
 */
export const readOnlyTools: ReadonlySet<string> = new Set([
  "art_list",
  "asset_list",
  "orchestrator_capabilities",
  "task_status",
  "thread_list",
  "thread_read",
  "vfx_validate",
]);
