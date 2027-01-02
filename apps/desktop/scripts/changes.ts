import { execFileSync } from "node:child_process";

// The release workflow runs this before it installs packages, so import only Node modules here.

// Work on these never reaches someone who runs the desktop app.
const internalScopes = new Set(["ci", "cloud", "deploy", "deps", "release", "web"]);
/** The kinds of change people notice, in the order the notes list them. */
export const order = ["feat", "perf", "fix"];

export type Change = { type: string; text: string; pullRequest?: number };

/** A pull request or commit title as a change users can notice, or nothing for internal work. */
function userChange(title: string, pullRequest?: number): Change | undefined {
  const match = /^(\w+)(?:\(([^)]*)\))?!?: (.+)$/.exec(title.trim());
  const type = match?.[1] ?? "feat";
  const text = match?.[3] ?? title.trim();
  const scopes = match?.[2]?.split(",") ?? [];
  if (!text || !order.includes(type)) return undefined;
  if (scopes.length && scopes.every((scope) => internalScopes.has(scope.trim()))) return undefined;
  return {
    type,
    text: text.charAt(0).toUpperCase() + text.slice(1),
    ...(pullRequest === undefined ? {} : { pullRequest }),
  };
}

/** Reads `git log --format=%s%x1f%b%x1e`. A merged pull request keeps its title in the body. */
export function readChanges(log: string) {
  return log.split("\x1e").flatMap((entry) => {
    const [subject = "", body = ""] = entry.trim().split("\x1f");
    const merge = /^Merge pull request #(\d+) /.exec(subject);
    if (!merge && subject.startsWith("Merge ")) return [];
    const title = merge ? (body.trim().split("\n")[0] ?? "") : subject;
    return userChange(title, merge ? Number(merge[1]) : undefined) ?? [];
  });
}

/** What people can notice in the app since a release. Empty when only internal work was merged. */
export function changesSince(version: string) {
  const log = (...args: string[]) =>
    readChanges(
      execFileSync("git", ["log", "--format=%s%x1f%b%x1e", ...args, `v${version}..HEAD`], {
        encoding: "utf8",
      }),
    );
  // Every merge counts, so a pull request merged into another one's branch is there too.
  return [...log("--merges"), ...log("--first-parent", "--no-merges")];
}
