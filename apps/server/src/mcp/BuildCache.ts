import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { toolDirectories } from "../toolchain/Toolchain.ts";

// Git's folder, Forge's logs and session files, and the places that Forge builds for Studio.
const ignored = /^(?:\.git|\.forge|[^/\\]+\.rbxlx?(?:\.lock)?)$/;
/** What a build writes, so it can differ before and after one. */
const output = /^(?:out|include)\/|^(?:flamework\.build|[^/]+\.tsbuildinfo)$/;
/** `bun install` writes these again each time, even when it has nothing to install. */
const rewritten = /^node_modules\/\.bin\//;
const largeBytes = 1_048_576n;
/** Two writes this close can leave the same timestamp. */
const timestampMs = 2000;

interface File {
  readonly path: string;
  readonly size: bigint;
  readonly changed: bigint;
  readonly stat: string;
}
export interface Scan {
  /** The worktree with the build's outputs, except its packages. */
  readonly content: string;
  /** What a build reads, with timestamps to see a file that changed and changed back. */
  readonly inputs: string;
  /** 60 MB in a new game, so their content is read only when a timestamp changed. */
  readonly packages: readonly File[];
  readonly packageStats: string;
  /** No package file is so recent that a second write could hide behind its timestamp. */
  readonly settled: boolean;
}
export interface Passed {
  readonly content: string;
  readonly packages: {
    readonly content: string;
    readonly stats: string;
    readonly settled: boolean;
  };
  /** Set when a running Forge session gave the answer in place of a compile. */
  readonly session: string | undefined;
  readonly filesLinted: number;
}

class Unreadable extends Schema.TaggedError<Unreadable>()("Unreadable", {
  message: Schema.String,
}) {}
const io = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new Unreadable({ message: String(cause) }) });
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const digest = (lines: readonly string[]) => sha256(lines.toSorted().join("\0"));

async function inspect(root: string, path: string): Promise<File> {
  const { size, mtimeNs, ctimeNs, ino } = await lstat(join(root, path), { bigint: true });
  return { path, size, changed: ctimeNs, stat: [size, mtimeNs, ctimeNs, ino].join(":") };
}

/** Oxlint skips the files that this list names. A linked worktree shares it with its repository. */
async function gitExclude(folder: string) {
  let git = join(folder, ".git");
  if ((await lstat(git)).isFile()) {
    git = resolve(folder, (await readFile(git, "utf8")).replace(/^gitdir: /, "").trim());
    git = resolve(git, (await readFile(join(git, "commondir"), "utf8")).trim());
  }
  return readFile(join(git, "info", "exclude"), "utf8").catch(() => "");
}

const list = async (folder: string) => {
  const root = await realpath(folder);
  const files: File[] = [];
  const others: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    const entries = await readdir(join(root, directory), { withFileTypes: true });
    await Promise.all(
      entries.map(async (entry) => {
        const path = directory + entry.name;
        if (ignored.test(path)) return;
        if (entry.isFile()) return void files.push(await inspect(root, path));
        if (entry.isDirectory()) {
          others.push(path + "/");
          return visit(path + "/");
        }
        const target = relative(root, await realpath(join(root, path)));
        const [top = ""] = target.split(sep);
        if (!top || top === ".." || isAbsolute(target) || ignored.test(top))
          throw new Error(`${path} links to a file that the scan does not read.`);
        others.push(`${path}>${target}`);
      }),
    );
  };
  await visit("");
  return { files, others };
};

const hash = (folder: string, files: readonly File[]) =>
  Effect.forEach(files, (file) => io(async () => sha256(await readFile(join(folder, file.path)))), {
    concurrency: 32,
  });

const packageContent = Effect.fn("BuildCache.packageContent")(function* (
  folder: string,
  { packages }: Scan,
) {
  const hashes = yield* hash(folder, packages);
  // The timestamps must belong to the content that was just read.
  const after = yield* io(() => Promise.all(packages.map(({ path }) => inspect(folder, path))));
  if (after.some(({ stat }, index) => stat !== packages[index]!.stat))
    return yield* new Unreadable({ message: "A file changed during the scan." });
  return digest(packages.map(({ path }, index) => `${path}:${hashes[index]}`));
});

/** Reads everything in a worktree that can change the result of a build. */
export const scan = Effect.fn("BuildCache.scan")(function* (dataDirectory: string, folder: string) {
  const recent = BigInt(Date.now() - timestampMs) * 1_000_000n;
  const { files, others } = yield* io(() => list(folder));
  const tools = yield* io(async () => [
    await gitExclude(folder),
    ...(await Promise.all(
      toolDirectories(dataDirectory).map(async (directory) => {
        const names = await readdir(directory);
        const found = await Promise.all(names.map((name) => inspect(directory, name)));
        return directory + digest(found.map(({ path, stat }) => `${path}:${stat}`));
      }),
    )),
  ]);
  const packages: File[] = [];
  const hashed: File[] = [];
  const large: string[] = [];
  const unread: string[] = [];
  for (const file of files) {
    const { path, size, changed, stat } = file;
    if (path.startsWith("node_modules/") && !rewritten.test(path)) packages.push(file);
    else if (size <= largeBytes || output.test(path)) hashed.push(file);
    else {
      // Models and maps can take hundreds of megabytes, so only a recent one is read.
      large.push(`${path}:${stat}`);
      if (changed < recent) unread.push(`${path}:${stat}`);
      else hashed.push(file);
    }
  }
  const hashes = yield* hash(folder, hashed);
  const packageStats = digest(packages.map(({ path, stat }) => `${path}:${stat}`));
  const result: Scan = {
    content: digest([
      ...tools,
      ...others,
      ...unread,
      ...hashed.map(({ path }, index) => `${path}:${hashes[index]}`),
    ]),
    inputs: digest([
      packageStats,
      ...tools,
      ...others.filter((path) => !output.test(path)),
      ...large,
      ...hashed.flatMap(({ path, size, stat }, index) =>
        output.test(path) || size > largeBytes
          ? []
          : [`${path}:${rewritten.test(path) ? "" : stat}:${hashes[index]}`],
      ),
    ]),
    packages,
    packageStats,
    settled: packages.every(({ changed }) => changed < recent),
  };
  return result;
});

const identity = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ pid: Schema.Int })),
);
/**
 * The running Forge session and the end of its compiler log. The session answers a build with its
 * last compile, which misses a new tsconfig, so that answer holds only until the session ends or
 * its compiler writes another line.
 */
export const session = (folder: string) =>
  io(async () => {
    const forge = join(folder, ".forge");
    const id = (await readFile(join(forge, "current"), "utf8")).trim();
    const { pid } = identity(await readFile(join(forge, "sessions", id, "supervisor.id"), "utf8"));
    process.kill(pid, 0);
    return `${id}:${(await inspect(forge, "logs/compiler.log")).stat}`;
  }).pipe(Effect.orElseSucceed(() => undefined));

/** Returns the pass again, with fresh timestamps, if a full build would find the same files. */
export const reuse = Effect.fn("BuildCache.reuse")(function* (
  folder: string,
  passed: Passed,
  current: Scan,
) {
  if (passed.content !== current.content) return undefined;
  if (passed.session !== undefined && passed.session !== (yield* session(folder))) return undefined;
  if (passed.packages.settled && passed.packages.stats === current.packageStats) return passed;
  // An install in another worktree touches the files that Bun links into every worktree.
  const content = yield* packageContent(folder, current);
  if (content !== passed.packages.content) return undefined;
  const { packageStats: stats, settled } = current;
  return { ...passed, packages: { content, stats, settled } };
});

/** Records a pass, unless something that the build reads changed while it ran. */
export const record = Effect.fn("BuildCache.record")(function* (
  folder: string,
  before: Scan,
  after: Scan,
  previous: Passed | undefined,
  pass: Pick<Passed, "session" | "filesLinted">,
) {
  if (before.inputs !== after.inputs) return undefined;
  const { content, packageStats: stats, settled } = after;
  const packages =
    previous?.packages.settled && previous.packages.stats === stats
      ? previous.packages
      : { content: yield* packageContent(folder, after), stats, settled };
  return { ...pass, content, packages };
});
