import { mkdir, opendir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ThreadError } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import { problem } from "../threads/Conversation.ts";
import {
  isMissing,
  readRegularFile,
  regularFile,
  safeDirectory,
  sameDirectory,
  type AssetDirectory,
} from "./WorktreeAssetFiles.ts";

/** Tells an agent that it can have another model write the file. A child has its own worktree. */
export const anyModel = (tool: string) =>
  `Write the file yourself, or have any model from orchestrator_capabilities write it with delegate_task. A child agent works in its own worktree, so ask it to check its file with ${tool} and to reply with the complete JSON. Then write that JSON to the same path here and run ${tool} yourself.`;

const maxBytes = 256 * 1024;
const maxFiles = 32;
const maxEntries = 1024;

export function worktreeJsonFiles<D extends { name: string }, A extends { file: string }>({
  folderName,
  suffix,
  kind,
  countLabel,
  filenameHelp,
  decode,
  makeEntry,
}: {
  folderName: string;
  suffix: string;
  kind: string;
  countLabel: string;
  filenameHelp: string;
  decode: (source: string) => D;
  makeEntry: (file: string, document: D) => A;
}) {
  const maxFilenameLength = 64 + suffix.length;
  const isFilename = (file: string) => {
    if (file.length > maxFilenameLength || !file.endsWith(suffix)) return false;
    const slug = file.slice(0, -suffix.length);
    return (
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
      !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug)
    );
  };

  type Entry = A | { file: string; error: string };

  async function read(directory: AssetDirectory, file: string): Promise<Entry | undefined> {
    if (!isFilename(file)) return { file, error: filenameHelp };
    try {
      const data = await readRegularFile(directory, file, maxBytes);
      if (!data) return undefined;
      if ("error" in data) return { file, error: data.error };
      try {
        const source = new TextDecoder("utf-8", { fatal: true }).decode(data.bytes);
        return makeEntry(file, decode(source));
      } catch (cause) {
        return {
          file,
          error:
            cause instanceof Error ? cause.message.slice(0, 1000) : `Invalid ${kind} document.`,
        };
      }
    } catch (error) {
      if (!isMissing(error)) return { file, error: `Could not read this ${kind} file.` };
      return undefined;
    }
  }

  async function scan(
    folder: string,
    requested?: string,
    importing = false,
  ): Promise<readonly Entry[]> {
    const directory = await safeDirectory(join(folder, folderName));
    if (!directory) return [];
    const names: string[] = [];
    let entries = 0;
    try {
      for await (const entry of await opendir(directory.path)) {
        if (++entries > maxEntries)
          throw problem(`The ${folderName} directory exceeds ${maxEntries} entries.`);
        if (!entry.isFile() || !entry.name.endsWith(suffix)) continue;
        if (!(await regularFile(join(directory.path, entry.name)))) continue;
        if (names.length === maxFiles)
          throw problem(`The ${folderName} directory exceeds ${maxFiles} ${countLabel}.`);
        names.push(entry.name);
      }
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    if (!(await sameDirectory(directory))) return [];
    if (
      importing &&
      requested !== undefined &&
      !names.includes(requested) &&
      (entries >= maxEntries || names.length >= maxFiles)
    )
      throw problem(`The ${folderName} directory is full.`);
    const selected =
      requested === undefined ? names.toSorted() : names.filter((file) => file === requested);
    const results: Entry[] = [];
    for (const file of selected) {
      // eslint-disable-next-line no-await-in-loop -- Keep each scan to one open file at a time.
      const entry = await read(directory, file);
      if (entry) results.push(entry);
    }
    return results;
  }

  const list = (folder: string, file?: string) =>
    Effect.tryPromise({
      try: () => scan(folder, file),
      catch: (cause) =>
        cause instanceof ThreadError
          ? cause
          : problem(`Could not read the ${folderName} directory.`),
    });

  const save = (folder: string, source: string) =>
    Effect.tryPromise({
      try: async () => {
        if (Buffer.byteLength(source) > maxBytes) throw problem("File exceeds 256 KiB.");
        const document = decode(source);
        const slug = document.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 64)
          .replace(/^-|-$/g, "");
        const file = slug + suffix;
        if (!isFilename(file)) throw problem(filenameHelp);
        const path = join(folder, folderName);
        await mkdir(path, { recursive: true });
        const directory = await safeDirectory(path);
        if (!directory) throw problem(`Choose a regular ${folderName} directory.`);
        const [existing] = await scan(folder, file, true);
        if (existing) {
          if (JSON.stringify(existing) === JSON.stringify(makeEntry(file, document))) return file;
          throw problem(`An edited or different ${kind} already exists at ${folderName}/${file}.`);
        }
        if (!(await sameDirectory(directory))) throw problem("The worktree directory changed.");
        await writeFile(join(path, file), source, { flag: "wx", mode: 0o600 });
        return file;
      },
      catch: (cause) =>
        cause instanceof ThreadError
          ? cause
          : problem(`Could not import the ${kind}. Check the directory and filename.`),
    });
  return { isFilename, list, save, maxFilenameLength };
}
