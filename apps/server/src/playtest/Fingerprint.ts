import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import * as Schema from "effect/Schema";

export type ScriptHash = {
  path: readonly string[];
  className: string;
  sha256: string;
};

class FingerprintError extends Schema.TaggedError<FingerprintError>()("FingerprintError", {
  message: Schema.String,
}) {}

const decodeNode = Schema.decodeUnknownSync(
  Schema.Struct({
    name: Schema.NonEmptyString,
    className: Schema.NonEmptyString,
    filePaths: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
    children: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  }),
);

function checkPath(folder: string, file: string) {
  const path = relative(folder, file);
  if (isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`))
    throw new FingerprintError({ message: "Rojo source escapes the game folder." });
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const unescapeXml = (value: string) =>
  value.replaceAll(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (match, hex, decimal, name) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (decimal) return String.fromCodePoint(Number(decimal));
    return entities[name] ?? match;
  });

/** Rojo writes the Luau source of a JSON module itself, so ask the same Rojo for that source. */
async function jsonSources(
  root: string,
  files: readonly string[],
  rojo: string,
): Promise<readonly string[]> {
  if (!files.length) return [];
  const folder = await mkdtemp(join(tmpdir(), "rofoundry-json-"));
  try {
    const tree = Object.fromEntries(files.map((file, index) => [`m${index}`, { $path: file }]));
    const project = join(folder, "default.project.json");
    await writeFile(
      project,
      JSON.stringify({ name: "modules", tree: { $className: "Folder", ...tree } }),
    );
    const output = join(folder, "modules.rbxmx");
    await promisify(execFile)(rojo, ["build", project, "-o", output], {
      cwd: root,
      timeout: 30_000,
      windowsHide: true,
    });
    const sources = new Map<string, string>();
    for (const [, properties] of (await readFile(output, "utf8")).matchAll(
      /<Item class="ModuleScript"[^>]*>\s*<Properties>([\s\S]*?)<\/Properties>/g,
    )) {
      const read = (key: string) =>
        new RegExp(`<string name="${key}">([^<]*)</string>`).exec(properties!)?.[1];
      const name = read("Name");
      const source = read("Source");
      if (name && source !== undefined) sources.set(name, unescapeXml(source));
    }
    return files.map((file, index) => {
      const source = sources.get(`m${index}`);
      if (source === undefined)
        throw new FingerprintError({ message: `Rojo built no module from ${file}.` });
      return source;
    });
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function fingerprint(folder: string, rojo: string): Promise<readonly ScriptHash[]> {
  const root = await realpath(folder);
  const { stdout } = await promisify(execFile)(rojo, ["sourcemap", "default.project.json"], {
    cwd: root,
    timeout: 30_000,
    windowsHide: true,
  });
  const game = decodeNode(JSON.parse(stdout));
  if (game.className !== "DataModel")
    throw new FingerprintError({ message: "Rojo sourcemap needs a DataModel root." });

  const scripts: { path: string[]; className: string; source: string }[] = [];
  function visit(nodes: readonly unknown[], parent: readonly string[]) {
    const names = new Set<string>();
    for (const child of nodes) {
      const { name, className, filePaths, children } = decodeNode(child);
      const path = [...parent, name];
      if (names.has(name))
        throw new FingerprintError({ message: `Duplicate Rojo path ${JSON.stringify(path)}.` });
      names.add(name);
      if (["Script", "LocalScript", "ModuleScript"].includes(className)) {
        const luau = filePaths?.filter((file) => /\.luau?$/.test(file)) ?? [];
        const json = filePaths?.filter((file) => /(?<!\.meta)\.json$/.test(file)) ?? [];
        const files = luau.length || className !== "ModuleScript" ? luau : json;
        const file = files[0];
        if (!file || files.length !== 1)
          throw new FingerprintError({
            message: `Script ${JSON.stringify(path)} needs exactly one Luau or JSON source file.`,
          });
        const source = resolve(root, file);
        checkPath(root, source);
        scripts.push({ path, className, source });
      } else if (!children?.length) {
        throw new FingerprintError({ message: `Incomplete Rojo path ${JSON.stringify(path)}.` });
      }
      if (children) visit(children, path);
    }
  }
  visit(game.children ?? [], []);
  if (!scripts.length) throw new FingerprintError({ message: "Rojo found no scripts." });
  const files = await Promise.all(
    scripts.map(async ({ source }) => {
      const canonical = await realpath(source);
      checkPath(root, canonical);
      return canonical;
    }),
  );
  const modules = files.filter((file) => file.endsWith(".json"));
  const generated = await jsonSources(root, modules, rojo);
  const hashes = await Promise.all(
    scripts.map(async ({ path, className }, index) => {
      const file = files[index]!;
      const text = file.endsWith(".json")
        ? generated[modules.indexOf(file)]!
        : await readFile(file, "utf8");
      const sha256 = createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
      return { pathKey: JSON.stringify(path), hash: { path, className, sha256 } };
    }),
  );
  hashes.sort((a, b) => (a.pathKey < b.pathKey ? -1 : 1));
  return hashes.map(({ hash }) => hash);
}

export function mismatches(
  expected: readonly ScriptHash[],
  actual: readonly ScriptHash[],
  allowExtra: boolean,
): string[] {
  const differences: string[] = [];
  const observed = new Map<string, ScriptHash>();
  for (const script of actual) {
    const path = JSON.stringify(script.path);
    if (observed.has(path)) differences.push(`Duplicate script ${path}.`);
    observed.set(path, script);
  }
  for (const script of expected) {
    const path = JSON.stringify(script.path);
    const found = observed.get(path);
    if (!found) differences.push(`Missing script ${path}.`);
    else {
      if (found.className !== script.className)
        differences.push(`Expected ${script.className} at ${path}, found ${found.className}.`);
      if (found.sha256 !== script.sha256) differences.push(`Source hash differs at ${path}.`);
    }
    observed.delete(path);
  }
  if (!allowExtra) for (const path of observed.keys()) differences.push(`Extra script ${path}.`);
  return differences;
}
