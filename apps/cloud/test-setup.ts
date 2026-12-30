import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleWorker } from "./local.ts";

// Runs once before the tests. The test processes inherit the variable.
export default async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "cloud-worker-"));
  const file = join(directory, "worker.json");
  await writeFile(file, JSON.stringify(await bundleWorker()));
  process.env.CLOUD_TEST_WORKER = file;
  return () => rm(directory, { recursive: true, force: true });
}
