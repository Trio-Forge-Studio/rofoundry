import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import * as Schema from "effect/Schema";
import { WslError } from "./Setup.ts";

const supported = /\.(?:lua|luau|json|txt|rbxm|rbxmx|csv|toml)$/i;
const validPart = (s: string) =>
  s.length > 0 && !/[. ]$|[<>:"\\|?*\p{Cc}]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(s);
const projectFile = (path: string) => path.toLowerCase().endsWith(".project.json");
export const isFile = (path: string) => supported.test(path) && !projectFile(path);
export function validPath(path: string, roots: ReadonlyArray<string>) {
  return (
    roots.some((root) => path === root || path.startsWith(root + "/")) &&
    path.split("/").every(validPart) &&
    isFile(path)
  );
}

export async function collect(folder: string, roots: ReadonlyArray<string>) {
  const files = new Map<string, string>();
  const add = async (path: string) => {
    if (!isFile(path)) return;
    if (!validPath(path, roots))
      throw new WslError({ message: "Unsupported Studio file: " + path });
    files.set(path, (await readFile(join(folder, path))).toString("base64"));
  };
  await Promise.all(
    roots.map(async (root) => {
      const base = join(folder, root);
      const info = await stat(base).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT")
          throw new WslError({ message: `The Rojo project maps "${root}", which does not exist.` });
        throw error;
      });
      if (!info.isDirectory()) return add(root);
      const entries = await readdir(base, { recursive: true, withFileTypes: true });
      await Promise.all(
        entries
          .filter((entry) => entry.isFile())
          .map((entry) =>
            add(relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/")),
          ),
      );
    }),
  );
  if (new Set([...files.keys()].map((file) => file.toLowerCase())).size !== files.size)
    throw new WslError({ message: "Studio cannot mirror files that differ only by case." });
  return files;
}

export function delta(before: Map<string, string>, after: Map<string, string>) {
  const files: Array<[string, string | null]> = [];
  for (const [key, value] of after) if (before.get(key) !== value) files.push([key, value]);
  for (const key of before.keys()) if (!after.has(key)) files.push([key, null]);
  return files;
}

const changes = Schema.Array(Schema.Tuple([Schema.String, Schema.NullOr(Schema.String)]));
export async function applyFiles(folder: string, roots: ReadonlyArray<string>, input: unknown) {
  const batch = Schema.decodeUnknownSync(changes)(input);
  if (!batch.every(([file]) => validPath(file, roots)))
    throw new WslError({ message: "Invalid Studio mirror path." });
  await Promise.all(
    batch
      .filter(([, value]) => value === null)
      .map(([file]) => rm(join(folder, file), { force: true })),
  );
  await Promise.all(
    batch.map(async ([file, value]) => {
      if (value === null) return;
      const path = join(folder, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, Buffer.from(value, "base64"));
    }),
  );
}

/** Points a Rojo project at the mirror, and lists the paths it maps so both sides copy only those. */
export function mirrorProject(input: unknown) {
  if (typeof input !== "string") throw new WslError({ message: "Missing Rojo project." });
  const roots = new Set<string>();
  const project = JSON.stringify(
    JSON.parse(input, (key: string, value: unknown) => {
      if (key !== "$path") return value;
      if (typeof value !== "string" || !value.split("/").every(validPart) || projectFile(value))
        throw new WslError({
          message: `WSL cannot open the Rojo path ${JSON.stringify(value)}. Use a file or folder inside the game, such as "models".`,
        });
      roots.add(value);
      return "mirror/" + value;
    }),
  );
  return { project, roots: [...roots] };
}
