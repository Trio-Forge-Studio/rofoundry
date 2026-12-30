import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

/**
 * Builds a Git repository once for a test file and returns a function that copies it to a new folder.
 * Creating one takes four to eight Git processes, which is slow on Windows.
 */
export function repositoryTemplate(build: (folder: string) => void) {
  let template: string | undefined;
  afterAll(() => {
    if (template) rmSync(template, { recursive: true, force: true, maxRetries: 3 });
  });
  return (folder: string) => {
    if (!template) {
      const created = mkdtempSync(join(tmpdir(), "repository-template-"));
      build(created);
      template = created;
    }
    cpSync(template, folder, { recursive: true, preserveTimestamps: true });
  };
}
