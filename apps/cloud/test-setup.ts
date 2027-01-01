import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startLocal } from "./local.ts";

// Runs once before the tests. The test processes inherit the variable.
export default async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "cloud-worker-"));
  const worker = await startLocal(
    crypto.randomUUID(),
    "local@example.com",
    () => {},
    "cloudflare",
    {},
    undefined,
    undefined,
    join(directory, "state"),
  );
  // Stopping the Worker writes its databases out, so the tests can copy the files.
  await worker.dispose();
  await writeFile(join(directory, "worker.json"), JSON.stringify(worker.built));
  process.env.CLOUD_TEST_DIRECTORY = directory;
  return () => rm(directory, { recursive: true, force: true, maxRetries: 5 });
}
