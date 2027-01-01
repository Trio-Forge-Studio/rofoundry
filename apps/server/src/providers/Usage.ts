import { hash } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { ProviderError, Provider, type UsageRow } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import prices from "./prices.json" with { type: "json" };

const readsAtOnce = 8;
const listingsAtOnce = 16;
const hourMs = 3600000;
type Counts = { input: number; cached: number; written: number; output: number };
type Sample = Counts & { hour: number; model: string };
const rates: Readonly<Record<string, readonly number[]>> = prices;
const estimate = (row: Sample) => {
  const price = rates[row.model.replace(/-\d{8}$/, "")];
  if (!Array.isArray(price)) return null;
  return {
    input: (row.input * price[0]) / 1e6,
    cached: (row.cached * price[1]) / 1e6,
    written: (row.written * price[2]) / 1e6,
    output: (row.output * price[3]) / 1e6,
  };
};
const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
const record = (value: unknown) => (isRecord(value) ? value : {});
const modelName = (value: unknown) =>
  typeof value === "string" && /^[\w.[\]:+/-]{1,128}$/.test(value) ? value : "Unknown model";
function tokens(raw: unknown, codex: boolean): Counts {
  const usage = record(raw);
  const cached = count(codex ? usage.cached_input_tokens : usage.cache_read_input_tokens);
  return {
    input: Math.max(0, count(usage.input_tokens) - (codex ? cached : 0)),
    cached,
    written: count(usage.cache_creation_input_tokens),
    output: count(usage.output_tokens),
  };
}

const lineFeed = 10;
const carriageReturn = 13;
const otherSeparators = /[\r\u2028\u2029]/;

function includesMarker(marker: string) {
  const bytes = Buffer.from(marker);
  return (line: Buffer | string) =>
    typeof line === "string" ? line.includes(marker) : line.includes(bytes);
}
const hasTokenCount = includesMarker('"token_count"');
const hasTurnContext = includesMarker('"turn_context"');
const hasUsage = includesMarker('"usage"');
const hasAssistant = includesMarker('"assistant"');

/** Where a read stopped, after the last complete line, and what the lines before it left behind. */
type Progress = {
  offset: number;
  /** Fingerprint of the bytes just before the offset. */
  mark: string;
  model: string;
  total: number;
  ids: string[];
  rows: Sample[];
};
const beginning = (): Progress => ({
  offset: 0,
  mark: "",
  model: "Unknown model",
  total: 0,
  ids: [],
  rows: [],
});

/** Raise this with every change to what a session line adds. Saved totals from before are read again. */
const parserVersion = 1;

function parser(progress: Progress, provider: Provider) {
  const rows = new Map(progress.rows.map((row) => [row.hour + " " + row.model, row]));
  const messages = new Set(progress.ids);
  function add(line: string) {
    let event: Record<string, unknown>;
    try {
      event = record(JSON.parse(line));
    } catch {
      return;
    }
    const timestamp = typeof event.timestamp === "string" ? Date.parse(event.timestamp) : NaN;
    if (!Number.isFinite(timestamp)) return;
    const hour = Math.floor(timestamp / hourMs) * hourMs;
    let value: Counts;
    if (provider === "codex") {
      const payload = record(event.payload);
      if (event.type === "turn_context") {
        progress.model = modelName(payload.model);
        return;
      }
      if (event.type !== "event_msg" || payload.type !== "token_count") return;
      const info = record(payload.info);
      const current = count(record(info.total_token_usage).total_tokens);
      if (current && current === progress.total) return;
      progress.total = current;
      value = tokens(info.last_token_usage, true);
    } else {
      if (event.type !== "assistant") return;
      const message = record(event.message);
      if (!message.usage || message.model === "<synthetic>") return;
      if (typeof message.id === "string") {
        if (messages.has(message.id)) return;
        messages.add(message.id);
        progress.ids.push(message.id);
      }
      progress.model = modelName(message.model);
      value = tokens(message.usage, false);
    }
    if (!value.input && !value.cached && !value.output && !value.written) return;
    const key = hour + " " + progress.model;
    const previous = rows.get(key);
    if (previous) {
      previous.input += value.input;
      previous.cached += value.cached;
      previous.output += value.output;
      previous.written += value.written;
    } else {
      const row = { hour, model: progress.model, ...value };
      rows.set(key, row);
      progress.rows.push(row);
    }
  }
  const relevant = (line: Buffer | string) =>
    provider === "codex"
      ? hasTokenCount(line) || hasTurnContext(line)
      : hasUsage(line) && hasAssistant(line);
  return (bytes: Buffer) => {
    if (!relevant(bytes)) return;
    const end = bytes.at(-1) === carriageReturn ? bytes.length - 1 : bytes.length;
    const line = bytes.toString("utf8", 0, end);
    if (otherSeparators.test(line)) {
      for (const part of line.split(otherSeparators)) if (relevant(part)) add(part);
    } else add(line);
  };
}

/**
 * Moves `progress` past the complete lines in `chunks`, which start at its offset. The returned
 * rows also count an unfinished last line, which the next read parses again.
 */
export async function collect(
  chunks: AsyncIterable<Buffer>,
  provider: Provider,
  progress = beginning(),
) {
  const consume = parser(progress, provider);
  const fragments: Buffer[] = [];
  let position = progress.offset;
  for await (const chunk of chunks) {
    let start = 0;
    for (let end = chunk.indexOf(lineFeed); end !== -1; end = chunk.indexOf(lineFeed, start)) {
      const line = chunk.subarray(start, end);
      if (fragments.length) {
        fragments.push(line);
        consume(Buffer.concat(fragments));
        fragments.length = 0;
      } else consume(line);
      start = end + 1;
      progress.offset = position + start;
    }
    if (start < chunk.length) fragments.push(Buffer.from(chunk.subarray(start)));
    position += chunk.length;
  }
  if (!fragments.length) return progress.rows;
  const unfinished = structuredClone(progress);
  parser(unfinished, provider)(Buffer.concat(fragments));
  return unfinished.rows;
}

const digest = (value: string | Buffer) => hash("sha256", value, "base64url");
const markBytes = 16 * 1024;

/** Reads a session file from `saved` if the bytes before that offset are the same, or in full. */
async function readSession(
  path: string,
  size: number,
  provider: Provider,
  saved: Progress | undefined,
  signal: AbortSignal,
) {
  const file = await open(path, "r");
  try {
    // The bytes before each chunk stay in front of it, so the mark covers what was parsed.
    const buffer = Buffer.allocUnsafe(markBytes + (Math.min(size, 256 * 1024) || 64 * 1024));
    let progress = beginning();
    if (saved?.offset) {
      const length = Math.min(markBytes, saved.offset);
      const start = markBytes - length;
      const { bytesRead } = await file.read(buffer, start, length, saved.offset - length);
      if (bytesRead === length && digest(buffer.subarray(start, markBytes)) === saved.mark)
        progress = structuredClone(saved);
    }
    let mark: Buffer | undefined;
    async function* chunks() {
      let position = progress.offset;
      while (true) {
        signal.throwIfAborted();
        // eslint-disable-next-line no-await-in-loop -- Each read overwrites the preceding chunk.
        const { bytesRead } = await file.read(buffer, markBytes, undefined, position);
        signal.throwIfAborted();
        if (!bytesRead) return;
        yield buffer.subarray(markBytes, markBytes + bytesRead);
        if (progress.offset > position) {
          const end = markBytes + progress.offset - position;
          mark = Buffer.from(buffer.subarray(end - Math.min(markBytes, progress.offset), end));
        }
        buffer.copyWithin(0, bytesRead, bytesRead + markBytes);
        position += bytesRead;
      }
    }
    const rows = await collect(chunks(), provider, progress);
    if (mark) progress.mark = digest(mark);
    return { progress, rows };
  } finally {
    await file.close();
  }
}

type Entry = {
  size: number;
  mtime: number;
  ctime: number;
  progress: Progress;
  /** The rows with an unfinished last line, when there is one. */
  rows?: Sample[];
};

/** One provider's parsed files. Keys are digests, so the file names no project. */
function store(folder: string, provider: Provider, capacity: number) {
  const path = join(folder, `usage-${provider}.json`);
  const checksum = (body: string) => digest(parserVersion + "\n" + body);
  async function load() {
    try {
      const text = await readFile(path, "utf8");
      const body = text.slice(text.indexOf("\n") + 1);
      // The checksum proves that this parser version wrote the whole body.
      if (text.startsWith(checksum(body) + "\n")) return new Map<string, Entry>(JSON.parse(body));
    } catch {
      // Without a readable cache, every session file is read again.
    }
    return new Map<string, Entry>();
  }
  let loading: Promise<Map<string, Entry>> | undefined;
  let changed = false;
  let writing = Promise.resolve();
  const entries = () => (loading ??= load());
  async function write() {
    if (!changed) return;
    changed = false;
    const all = await entries();
    // Every period ends today, so the files that changed last serve the most reports.
    const old = [...all].toSorted(([, a], [, b]) => b.mtime - a.mtime).slice(capacity);
    for (const [key] of old) all.delete(key);
    try {
      const body = JSON.stringify([...all]);
      await mkdir(folder, { recursive: true });
      await writeFile(path + ".tmp", checksum(body) + "\n" + body);
      await rename(path + ".tmp", path);
    } catch {
      // A full or read-only disk must not break the report. The next report tries again.
      changed = true;
    }
  }
  return {
    entries,
    change() {
      changed = true;
    },
    save: () => (writing = writing.then(write)),
  };
}

function limiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <A>(run: () => Promise<A>) => {
    if (active < limit) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

const root = (provider: Provider) =>
  provider === "codex"
    ? join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions")
    : join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
export function history(folder: string, capacity = 4096) {
  const stores = {
    claude: store(folder, "claude", capacity),
    codex: store(folder, "codex", capacity),
  };
  const scan = async (provider: Provider, days: number, signal: AbortSignal) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - days + 1);
    const cutoff = days === 1 ? (Math.floor(Date.now() / hourMs) - 23) * hourMs : start.getTime();
    const cache = await stores[provider].entries();
    let skipped = 0;
    const listing = limiter(listingsAtOnce);
    const list = async (directory: string): Promise<string[]> => {
      const entries = await listing(() => {
        signal.throwIfAborted();
        return readdir(directory, { withFileTypes: true });
      }).catch((error: NodeJS.ErrnoException) => {
        signal.throwIfAborted();
        if (error.code !== "ENOENT") skipped++;
        return [];
      });
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const found = await Promise.all(
        entries.map(async (entry) => {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) return list(path);
          return entry.isFile() && entry.name.endsWith(".jsonl") ? path : [];
        }),
      );
      return found.flat();
    };
    const files = (await list(root(provider))).map((path) => ({ path, key: digest(path) }));
    signal.throwIfAborted();
    if (!skipped) {
      const present = new Set(files.map(({ key }) => key));
      for (const key of cache.keys()) {
        if (present.has(key)) continue;
        cache.delete(key);
        stores[provider].change();
      }
    }
    const read = async (path: string, key: string) => {
      const { size, mtimeMs, ctimeMs } = await stat(path);
      signal.throwIfAborted();
      if (mtimeMs < cutoff) return undefined;
      const saved = cache.get(key);
      if (saved?.size === size && saved.mtime === mtimeMs && saved.ctime === ctimeMs)
        return saved.rows ?? saved.progress.rows;
      // Sessions only grow. Any other change means that the file was rewritten.
      const earlier = saved && size > saved.size ? saved.progress : undefined;
      const { progress, rows } = await readSession(path, size, provider, earlier, signal);
      const after = await stat(path);
      signal.throwIfAborted();
      // A rewrite during the read can mix two versions, so the next change reads the file in full.
      const steady = after.size === size && after.mtimeMs === mtimeMs;
      const entry: Entry = {
        size,
        mtime: mtimeMs,
        ctime: ctimeMs,
        progress: steady ? progress : beginning(),
      };
      if (rows !== entry.progress.rows) entry.rows = rows;
      cache.set(key, entry);
      stores[provider].change();
      return rows;
    };
    const reading = limiter(readsAtOnce);
    const sessions = await Promise.all(
      files.map(({ path, key }) =>
        reading(async () => {
          signal.throwIfAborted();
          return read(path, key);
        }).catch(() => {
          signal.throwIfAborted();
          skipped++;
          return undefined;
        }),
      ),
    );
    const rows: UsageRow[] = [];
    let session = 0;
    for (const samples of sessions) {
      if (!samples) continue;
      session++;
      for (const sample of samples) {
        if (sample.hour >= cutoff && sample.hour <= Date.now())
          rows.push({ ...sample, session, cost: estimate(sample) });
      }
    }
    return { rows, skipped };
  };
  return async (provider: Provider, days: number, signal: AbortSignal) => {
    try {
      return await scan(provider, days, signal);
    } finally {
      await stores[provider].save();
    }
  };
}
export function makeUsage(dataDirectory: string) {
  const scan = history(join(dataDirectory, "cache"));
  return ({ provider, days }: { provider: Provider; days: number }) =>
    Effect.tryPromise({
      try: (signal) => scan(provider, days, signal),
      catch: () => new ProviderError({ message: "Could not read local session usage." }),
    });
}
