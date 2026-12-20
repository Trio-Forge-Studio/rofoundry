import { record } from "@/parse";

/**
 * Posts from the browser through the site, which forwards to the cloud Worker. Resolves to the
 * status and the answer, or to status 0 when the site cannot be reached.
 */
export const postCloud = (path: string, body?: object) =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).then(
    async (response) => ({
      status: response.status,
      body: record(await response.json().catch(() => null)),
    }),
    () => ({ status: 0, body: record(null) }),
  );
