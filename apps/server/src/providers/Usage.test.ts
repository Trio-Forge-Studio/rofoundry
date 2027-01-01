import { it, expect, vi, onTestFinished } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
  appendFileSync,
  statSync,
  utimesSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { collect, history } from "./Usage.ts";
import { readLimits } from "./Providers.ts";

vi.mock(import("node:fs/promises"), async (original) => {
  const fs = await original();
  return { ...fs, open: vi.fn(fs.open) };
});

const timestamp = "2026-03-01T12:15:00Z";
const line = (event: object) => JSON.stringify({ timestamp, ...event });
async function* chunks(text: string, width: number) {
  const bytes = Buffer.from(text);
  for (let i = 0; i < bytes.length; i += width) yield bytes.subarray(i, i + width);
}
const message = (id: string) => ({
  type: "assistant",
  message: {
    id,
    model: "claude-opus-5-5",
    content: "PRIVATE CONTENT",
    usage: {
      input_tokens: 10,
      output_tokens: 5,
      cache_read_input_tokens: 20,
      cache_creation_input_tokens: 3,
    },
  },
});
it("counts a Claude message once across content blocks and omits its contents", async () => {
  const text = [message("a"), message("a"), message("b")].map(line).join("\n");
  const rows = await collect(chunks(text, 128), "claude");
  expect(rows).toEqual([
    {
      hour: Date.parse("2026-03-01T12:00:00Z"),
      model: "claude-opus-5-5",
      input: 20,
      output: 10,
      cached: 40,
      written: 6,
    },
  ]);
});
it.each(["\r\n", "\r", "\u2028", "\u2029"])(
  "preserves split UTF-8 IDs and skips malformed records separated by %j",
  async (separator) => {
    const text = [
      line(message("🌒")),
      '{"type":"assistant","usage":',
      line(message("🌒")),
      line(message("🌔")),
    ].join(separator);
    expect(await collect(chunks(text, 1), "claude")).toMatchObject([
      { model: "claude-opus-5-5", input: 20, output: 10 },
    ]);
  },
);
it("excludes cached Codex tokens from fresh input and ignores replayed totals", async () => {
  const usage = {
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        last_token_usage: { input_tokens: 50, cached_input_tokens: 40, output_tokens: 5 },
        total_token_usage: { total_tokens: 55 },
      },
    },
  };
  const context = { type: "turn_context", payload: { model: "gpt-6.3-astra" } };
  const text = [context, usage, usage].map(line).join("\r\n");
  const rows = await collect(chunks(text, 5), "codex");
  expect(rows).toEqual([
    {
      hour: Date.parse("2026-03-01T12:00:00Z"),
      model: "gpt-6.3-astra",
      input: 10,
      output: 5,
      cached: 40,
      written: 0,
    },
  ]);
});
function projects() {
  const root = mkdtempSync(join(tmpdir(), "hp-usage-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", root);
  vi.stubEnv("CODEX_HOME", root);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });
  return join(root, "projects");
}
/** The cache folder beside the sessions of the running test. */
const cache = () => join(process.env.CLAUDE_CONFIG_DIR ?? "", "cache");
it("counts the first Claude usage when a UTF-8 message ID spans file reads", async () => {
  const dir = projects();
  mkdirSync(dir);
  const event = { ...message("🌒"), timestamp: new Date().toISOString() };
  const first = JSON.stringify(event);
  const padding = " ".repeat(256 * 1024 - first.indexOf("🌒") - 2);
  event.message.usage.input_tokens = 30;
  writeFileSync(join(dir, "session.jsonl"), padding + first + "\n" + JSON.stringify(event));
  const report = await history(cache())("claude", 7, new AbortController().signal);
  expect(report).toMatchObject({ skipped: 0, rows: [{ input: 10, output: 5 }] });
});
it("keeps sessions in folder order across batches and cache hits", async () => {
  const root = projects();
  const now = new Date().toISOString();
  const expected = Array.from({ length: 19 }, (_, i) => ({ session: i + 1, model: `model-${i}` }));
  for (const { session, model } of expected.toReversed()) {
    const dir = join(root, String(session).padStart(2, "0"), "nested");
    mkdirSync(dir, { recursive: true });
    const event = {
      type: "assistant",
      timestamp: now,
      message: { ...message("a").message, model },
    };
    const padding = session === 1 ? "x".repeat(512 * 1024) + "\n" : "";
    writeFileSync(join(dir, "session.jsonl"), padding + JSON.stringify(event));
  }
  const scan = history(cache());
  const signal = new AbortController().signal;
  const report = await scan("claude", 7, signal);
  expect(report).toMatchObject({ skipped: 0, rows: expected });
  expect(await scan("claude", 7, signal)).toEqual(report);
});
it("propagates cancellation while opening the session directory", async () => {
  mkdirSync(projects());
  const controller = new AbortController();
  const pending = history(cache())("claude", 7, controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
it("reopens only the overflow on repeated scans larger than the cache", async () => {
  const dir = projects();
  mkdirSync(dir);
  vi.stubEnv("CODEX_HOME", dir);
  const event = JSON.stringify({ ...message("one"), timestamp: new Date().toISOString() });
  for (let i = 0; i < 24; i++) writeFileSync(join(dir, `${i}.jsonl`), event);
  const opens = vi.mocked(open).mockClear();
  const scan = history(cache(), 16);
  const signal = new AbortController().signal;
  const report = await scan("claude", 7, signal);
  expect(report.rows).toHaveLength(24);
  expect(opens).toHaveBeenCalledTimes(24);
  const refresh = async (days: number) => {
    opens.mockClear();
    const aborted = AbortSignal.abort();
    await expect(scan("codex", days, aborted)).rejects.toBe(aborted.reason);
    const reports = await Promise.all([scan("claude", days, signal), scan("codex", days, signal)]);
    expect(reports).toEqual([report, { rows: [], skipped: 0 }]);
    expect(opens).toHaveBeenCalledTimes(8);
  };
  await refresh(90);
  await refresh(7);
});
it("replaces changed entries in a full cache and reuses space after a deletion", async () => {
  const dir = projects();
  mkdirSync(dir);
  const event = (id: string) =>
    JSON.stringify({ ...message(id), timestamp: new Date().toISOString() });
  const first = join(dir, "a.jsonl");
  const second = join(dir, "b.jsonl");
  const scan = history(cache(), 2);
  const signal = new AbortController().signal;
  const read = () => scan("claude", 7, signal);
  writeFileSync(first, event("a"));
  await read();
  writeFileSync(second, event("b"));
  await read();
  appendFileSync(second, "\n" + event("c"));
  const opens = vi.mocked(open).mockClear();
  expect((await read()).rows).toMatchObject([{ input: 10 }, { input: 20 }]);
  await read();
  expect(opens).toHaveBeenCalledTimes(1);
  rmSync(first);
  writeFileSync(join(dir, "c.jsonl"), event("d"));
  expect((await read()).rows).toMatchObject([{ input: 20 }, { input: 10 }]);
  await read();
  await read();
  opens.mockClear();
  await read();
  expect(opens).not.toHaveBeenCalled();
});
it("returns only usage aggregates, refreshes changed files and leaves unknown prices unset", async () => {
  const dir = join(projects(), "private-game");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "session.jsonl");
  const now = new Date().toISOString();
  writeFileSync(file, JSON.stringify({ ...message("one"), timestamp: now }) + "\n");
  const scan = history(cache());
  const signal = new AbortController().signal;
  const first = await scan("claude", 7, signal);
  expect(first.rows[0]?.cost).toEqual({
    input: 40 / 1e6,
    cached: 4 / 1e6,
    written: 15 / 1e6,
    output: 100 / 1e6,
  });
  expect(JSON.stringify(first)).not.toMatch(/PRIVATE CONTENT|private-game|session.jsonl/);
  appendFileSync(
    file,
    JSON.stringify({
      timestamp: now,
      type: "assistant",
      message: { ...message("two").message, model: "unpriced" },
    }) + "\n",
  );
  const second = await scan("claude", 7, signal);
  expect(second.rows).toHaveLength(2);
  expect(second.rows[1]?.cost).toBeNull();
});
const { signal } = new AbortController();
const session = (...ids: string[]) =>
  ids.map((id) => JSON.stringify({ ...message(id), timestamp: new Date().toISOString() }) + "\n");
/** What a server that starts now reports, and how many session files it opens for that. */
async function restart(days = 7) {
  const opens = vi.mocked(open).mockClear();
  const report = await history(cache())("claude", days, signal);
  return { ...report, opened: opens.mock.calls.length };
}
it("reuses saved totals after a restart and reads only what a session gained", async () => {
  const dir = projects();
  mkdirSync(dir);
  const file = join(dir, "a.jsonl");
  writeFileSync(file, "x".repeat(600 * 1024) + "\n" + session("a", "b").join(""));
  writeFileSync(join(dir, "b.jsonl"), session("c").join(""));
  const first = await restart();
  expect(first).toMatchObject({ opened: 2, rows: [{ input: 20 }, { input: 10 }] });
  expect(await restart()).toEqual({ ...first, opened: 0 });
  appendFileSync(file, session("b", "d").join(""));
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  let bytes = 0;
  vi.mocked(open).mockImplementationOnce(async (...args) => {
    const handle = await actual.open(...args);
    const read = handle.read.bind(handle);
    handle.read = async (...input: Parameters<typeof read>) => {
      const result = await read(...input);
      bytes += result.bytesRead;
      return result;
    };
    return handle;
  });
  expect(await restart()).toMatchObject({ opened: 1, rows: [{ input: 30 }, { input: 10 }] });
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThan(64 * 1024);
});
it.each(["claude", "codex"] as const)(
  "gives the same %s totals wherever the previous read stopped",
  async (provider) => {
    const dir = join(projects(), provider === "codex" ? "../sessions" : "");
    mkdirSync(dir);
    const now = new Date().toISOString();
    const spent = (total: number) => ({
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          last_token_usage: { input_tokens: 50, cached_input_tokens: 40, output_tokens: total },
          total_token_usage: { total_tokens: total },
        },
      },
    });
    const turn = (model: string) => ({ type: "turn_context", payload: { model } });
    const events =
      provider === "codex"
        ? [turn("gpt-6.3-astra"), spent(55), spent(55), turn("gpt-6-luna"), spent(70), spent(70)]
        : [message("🌒"), message("🌒"), { type: "user" }, message("🌔"), message("🌒")];
    const bytes = Buffer.from(
      events.map((event) => JSON.stringify({ ...event, timestamp: now })).join("\r\n"),
    );
    async function* whole() {
      yield bytes;
    }
    const expected = await collect(whole(), provider);
    const file = join(dir, "session.jsonl");
    for (let cut = 1; cut < bytes.length; cut += 11) {
      writeFileSync(file, bytes.subarray(0, cut));
      // eslint-disable-next-line no-await-in-loop -- Each cut reuses the same file and cache.
      await history(cache())(provider, 7, signal);
      appendFileSync(file, bytes.subarray(cut));
      // eslint-disable-next-line no-await-in-loop -- Each cut reuses the same file and cache.
      const { rows } = await history(cache())(provider, 7, signal);
      expect(rows.map(({ session: _session, cost: _cost, ...row }) => row)).toEqual(expected);
    }
  },
);
it("reads a rewritten or truncated session in full after a restart", async () => {
  const dir = projects();
  mkdirSync(dir);
  const file = join(dir, "a.jsonl");
  const write = (...ids: string[]) => writeFileSync(file, session(...ids).join(""));
  write("a", "b", "c");
  expect((await restart()).rows).toMatchObject([{ input: 30 }]);
  // The offset still falls on a line break, but after other lines.
  write("d", "e", "f", "g");
  expect((await restart()).rows).toMatchObject([{ input: 40 }]);
  write("d");
  expect((await restart()).rows).toMatchObject([{ input: 10 }]);
  const { atime, mtime } = statSync(file);
  writeFileSync(file, readFileSync(file, "utf8").replace('"input_tokens":10', '"input_tokens":70'));
  utimesSync(file, atime, mtime);
  expect((await restart()).rows).toMatchObject([{ input: 70 }]);
});
it("replaces a damaged or outdated cache and reports without a writable one", async () => {
  const dir = projects();
  mkdirSync(dir);
  writeFileSync(join(dir, "a.jsonl"), session("a").join(""));
  const first = await restart();
  const saved = join(cache(), "usage-claude.json");
  const text = readFileSync(saved, "utf8");
  const damaged = [
    "",
    "null",
    text.slice(0, -20),
    text.replace('"input":10', '"input":99'),
    // A checksum from another parser version does not match this one.
    text.replace(/^.+/, (sum) => sum.replaceAll(/./g, "A")),
  ];
  for (const content of damaged) {
    writeFileSync(saved, content);
    writeFileSync(saved + ".tmp", text.slice(0, 50));
    // eslint-disable-next-line no-await-in-loop -- Each case replaces the same cache file.
    expect(await restart()).toEqual(first);
    // eslint-disable-next-line no-await-in-loop -- Each case replaces the same cache file.
    expect(await restart()).toEqual({ ...first, opened: 0 });
  }
  rmSync(cache(), { recursive: true });
  writeFileSync(cache(), "");
  expect(await restart()).toEqual(first);
  expect(await restart()).toEqual(first);
});
it("forgets deleted sessions and saves no content or project name", async () => {
  const dir = join(projects(), "private-game");
  mkdirSync(dir, { recursive: true });
  const deleted = join(dir, "a.jsonl");
  writeFileSync(deleted, session("gone").join(""));
  writeFileSync(join(dir, "b.jsonl"), session("kept").join(""));
  await restart();
  rmSync(deleted);
  expect((await restart()).rows).toMatchObject([{ session: 1, input: 10 }]);
  expect(readdirSync(cache())).toEqual(["usage-claude.json"]);
  const text = readFileSync(join(cache(), "usage-claude.json"), "utf8");
  expect(text).toContain("kept");
  expect(text).not.toMatch(/gone|PRIVATE CONTENT|private-game|jsonl/);
});
it("keeps the cache correct through a cancelled scan and two scans at once", async () => {
  const dir = projects();
  mkdirSync(dir);
  const padding = "x".repeat(512 * 1024) + "\n";
  for (let i = 0; i < 24; i++)
    writeFileSync(join(dir, `${i}.jsonl`), padding + session("a", "b").join(""));
  const scan = history(cache());
  const controller = new AbortController();
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  let opened = 0;
  onTestFinished(() => void vi.mocked(open).mockReset());
  vi.mocked(open).mockImplementation((...args) => {
    if (++opened === 12) controller.abort();
    return actual.open(...args);
  });
  const pending = scan("claude", 7, controller.signal);
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(opened).toBeLessThan(24);
  const [week, month] = await Promise.all([scan("claude", 7, signal), scan("claude", 30, signal)]);
  expect(week.rows.map(({ input }) => input)).toEqual(Array(24).fill(20));
  expect(month).toEqual(week);
  expect(await restart()).toEqual({ ...week, opened: 0 });
});
it("displays real reset windows and leaves unavailable limits empty", () => {
  expect(
    readLimits({
      rateLimits: {
        primary: null,
        secondary: { windowDurationMins: 10080, usedPercent: 36, resetsAt: 1000 },
      },
    }),
  ).toEqual([{ label: "Weekly", used: 36, reset: 1000000 }]);
  expect(readLimits(null)).toEqual([]);
});
