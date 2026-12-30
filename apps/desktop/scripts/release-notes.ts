import Anthropic from "@anthropic-ai/sdk";
import { updateFeedUrl } from "@rofoundry/contracts/release";
import * as Schema from "effect/Schema";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { locales } from "../src/renderer/i18n/locales.ts";
import { readChangelog, type Highlight, type ReleaseNote } from "../src/shared/releaseNotes.ts";
import { latestTags } from "./release.ts";

const languages = Object.entries(locales).map(([id, { label }]) => ({ id, label }));
const maxHighlights = 7;
/** Releases a feed describes. An install further behind sees only these. */
const keptReleases = 10;

// Work on these never reaches someone who runs the desktop app.
const internalScopes = new Set(["ci", "cloud", "deploy", "deps", "release", "web"]);
const order = ["feat", "perf", "fix"];

export type Change = { type: string; text: string; pullRequest?: number };

/** A pull request or commit title as a change users can notice, or nothing for internal work. */
export function userChange(title: string, pullRequest?: number): Change | undefined {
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

type Summary = { highlights: Record<string, Highlight[]>; covered: number };

/** The titles themselves, features first. */
export function titleSummary(changes: readonly Change[]): Summary {
  const sorted = changes.toSorted((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const shown = sorted.slice(0, maxHighlights);
  return { highlights: { en: shown.map(({ text }) => ({ text })) }, covered: shown.length };
}

const Selection = Schema.Struct({
  highlights: Schema.Array(
    Schema.Struct({
      changes: Schema.Array(Schema.Int),
      written: Schema.Record(
        Schema.String,
        Schema.Struct({ label: Schema.String, text: Schema.String }),
      ),
    }),
  ),
});
const decodeSelection = Schema.decodeUnknownSync(Schema.fromJsonString(Selection));

const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const selectionSchema = object({
  highlights: {
    type: "array",
    items: object({
      changes: { type: "array", items: { type: "integer" } },
      written: object(
        Object.fromEntries(
          languages.map(({ id }) => [
            id,
            object({ label: { type: "string" }, text: { type: "string" } }),
          ]),
        ),
      ),
    }),
  },
});

const instructions = `Write the highlights of the update popover in Rofoundry, a desktop app where people build Roblox games with coding agents. Readers make games and may not be programmers.

Choose at most ${maxHighlights} highlights from the numbered changes. A change earns one when it lets people do something new, changes or removes something they use, or fixes something that stopped them in normal use. Leave routine fixes, polish and internal work out: the app counts them on a separate line. Lead with new capabilities. Merge changes that give the same result. If nothing qualifies, return no highlights.

Each highlight has a label of two to four words with no final period, and a text of one sentence of at most 20 words that says what people can do now. Use the names the app shows. Leave out implementation details, pull request numbers, hype and em dashes. Describe only what the changes say.

Write each highlight in every requested language (${languages.map(({ id, label }) => `${id}: ${label}`).join(", ")}). Each must read as if written in that language first. In "changes", list the numbers of all changes the highlight covers.`;

/** Checks what the model chose. It throws on a change number the model made up. */
export function selectionSummary(answer: string, changes: readonly Change[]): Summary {
  const chosen = decodeSelection(answer).highlights.slice(0, maxHighlights);
  const covered = new Set(chosen.flatMap((highlight) => highlight.changes));
  for (const number of covered)
    if (!changes[number - 1]) throw new Error(`The summary names an unknown change ${number}.`);
  return {
    highlights: Object.fromEntries(
      languages.map(({ id }) => [
        id,
        chosen.map(({ written }) => {
          const highlight = written[id];
          if (!highlight) throw new Error(`The summary has no ${id} text.`);
          return highlight;
        }),
      ]),
    ),
    covered: covered.size,
  };
}

const decodePullRequest = Schema.decodeUnknownSync(
  Schema.Struct({ body: Schema.NullOr(Schema.String) }),
);

async function description(repository: string, number: number, token: string | undefined) {
  const response = await fetch(`https://api.github.com/repos/${repository}/pulls/${number}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Pull request ${number} answered HTTP ${response.status}.`);
  const { body } = decodePullRequest(await response.json());
  return (body ?? "").replace(/\s+/g, " ").trim().slice(0, 600);
}

async function modelSummary(changes: readonly Change[]): Promise<Summary> {
  const { GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  const lines = await Promise.all(
    changes.map(async ({ type, text, pullRequest }, index) => {
      const line = `[${index + 1}] ${type}: ${text}`;
      if (!GITHUB_REPOSITORY || pullRequest === undefined) return line;
      // A title alone still says what changed.
      const body = await description(GITHUB_REPOSITORY, pullRequest, GITHUB_TOKEN).catch(() => "");
      return body ? `${line}\n  ${body}` : line;
    }),
  );
  const response = await new Anthropic({ timeout: 120_000, maxRetries: 1 }).messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16_000,
    system: instructions,
    output_config: { effort: "low", format: { type: "json_schema", schema: selectionSchema } },
    messages: [{ role: "user", content: lines.join("\n") }],
  });
  if (response.stop_reason !== "end_turn")
    throw new Error(`The summary stopped with ${response.stop_reason}.`);
  const answer = response.content.flatMap((block) => (block.type === "text" ? [block.text] : []));
  return selectionSummary(answer.join(""), changes);
}

/** Puts a release on top of the feed's history. A release with nothing to tell adds no entry. */
export function addRelease(history: readonly ReleaseNote[], release: ReleaseNote) {
  const older = history.filter(({ version }) => version !== release.version);
  const empty = !release.highlights["en"]?.length && !release.more;
  return (empty ? older : [release, ...older]).slice(0, keptReleases);
}

/** JSON is valid YAML, so the notes fit on one line of the feed file. */
export const withChangelog = (feed: string, changelog: readonly ReleaseNote[]) =>
  `${feed.trimEnd()}\nchangelog: ${JSON.stringify(changelog)}\n`;

const warn = (message: string, error: unknown) =>
  console.log(`::warning::${message}: ${String(error).replaceAll("\n", " ")}`);

async function publishedHistory(file: string) {
  const response = await fetch(`${updateFeedUrl}/${file}?check=${Date.now().toString(36)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return readChangelog(parse(await response.text())?.changelog);
}

if (import.meta.main) {
  const { CHANNEL, VERSION, ANTHROPIC_API_KEY } = process.env;
  const feed = process.argv[2];
  if ((CHANNEL !== "canary" && CHANNEL !== "stable") || !VERSION || !feed)
    throw new Error("Set CHANNEL and VERSION, and pass the feed file to write the notes into.");
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });
  const previous = latestTags(git("tag", "--list", "v*").split(/\r?\n/))[CHANNEL];
  if (!previous) throw new Error(`No earlier ${CHANNEL} release to compare with.`);
  const log = (...args: string[]) =>
    readChanges(git("log", "--format=%s%x1f%b%x1e", ...args, `v${previous.version}..HEAD`));
  // Every merge counts, so a pull request merged into another one's branch is there too.
  const changes = [...log("--merges"), ...log("--first-parent", "--no-merges")];

  let summary = titleSummary(changes);
  if (ANTHROPIC_API_KEY && changes.length)
    summary = await modelSummary(changes).catch((error: unknown) => {
      warn("Using pull request titles as release notes", error);
      return summary;
    });
  const history = await publishedHistory(CHANNEL === "stable" ? "latest.yml" : "canary.yml").catch(
    (error: unknown) => {
      warn("Could not read the notes of earlier releases", error);
      return [];
    },
  );
  const { highlights, covered } = summary;
  const changelog = addRelease(history, {
    version: VERSION,
    date: new Date().toISOString(),
    highlights,
    more: changes.length - covered,
  });
  writeFileSync(feed, withChangelog(readFileSync(feed, "utf8"), changelog));
  console.log(JSON.stringify(changelog[0], null, 2));
}
