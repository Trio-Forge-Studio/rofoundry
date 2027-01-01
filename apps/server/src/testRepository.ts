import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

// A throwaway repository doesn't need a maintenance process after each commit.
export const gitIn =
  (folder: string) =>
  (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "maintenance.auto=false",
        "-c",
        "core.hooksPath=",
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd: folder, windowsHide: true, encoding: "utf8", stdio: "pipe" },
    ).trim();

/** Copy one repository per test, keeping the commit IDs from the original build. */
export function repositoryTemplate<T>(build: (folder: string) => T) {
  let template: { folder: string; value: T } | undefined;
  afterAll(() => {
    if (template) rmSync(template.folder, { recursive: true, force: true, maxRetries: 3 });
  });
  return (folder: string) => {
    if (!template) {
      const created = mkdtempSync(join(tmpdir(), "repository-template-"));
      template = { folder: created, value: build(created) };
    }
    cpSync(template.folder, folder, { recursive: true, preserveTimestamps: true });
    return template.value;
  };
}
