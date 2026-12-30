import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import {
  telemetryPath,
  type TelemetryBatch,
  type TelemetrySpan,
} from "@rofoundry/contracts/telemetry";
import type { OtlpTracer } from "effect/observability";
import { test, type TestContext } from "vitest";
import { startLocal } from "./local.ts";

const span: TelemetrySpan = {
  name: "ProjectStore.list",
  kind: "client",
  traceId: "0123456789abcdef0123456789abcdef",
  spanId: "fedcba9876543210",
  parentSpanId: "0123456789abcdef",
  startTimeMs: 1800000000000.5,
  durationMs: 1.125,
  outcome: "failure",
};
const batch: TelemetryBatch = {
  appVersion: "1.0.0-canary.20261216.1",
  channel: "canary",
  runtime: "main",
  platform: "win32",
  instanceId: "a".repeat(32),
  spans: [span],
};

// A stand-in for Axiom, and a prod Worker that forwards to it.
async function startAxiom({
  expect,
  onTestFinished,
}: Pick<TestContext, "expect" | "onTestFinished">) {
  const token = crypto.randomUUID();
  const batches: OtlpTracer.TraceData[] = [];
  // What Axiom answers to each upload in turn, then 200. The Worker's own spans always get 200.
  let answers: (number | "timeout")[] = [];
  const isWorker = (data: OtlpTracer.TraceData) =>
    JSON.stringify(data.resourceSpans[0]?.resource).includes('"rofoundry-cloud"');
  const receiver = createServer(async (req, res) => {
    expect(req.url).toBe("/v1/traces");
    expect(req.headers.authorization).toBe("Bearer " + token);
    expect(req.headers["x-axiom-dataset"]).toBe("local-traces");
    const data: OtlpTracer.TraceData = JSON.parse(await text(req));
    batches.push(data);
    const answer = isWorker(data) ? 200 : (answers.shift() ?? 200);
    if (answer !== "timeout") res.writeHead(answer).end();
  }).listen(0, "127.0.0.1");
  await once(receiver, "listening");
  onTestFinished(() => {
    receiver.closeAllConnections();
    return receiver[Symbol.asyncDispose]();
  });
  const address = receiver.address();
  if (!address || typeof address === "string") throw new Error("Missing local port");
  const env = {
    ALCHEMY_STAGE: "prod",
    AXIOM_TRACES_DATASET: "local-traces",
    AXIOM_INGEST_TOKEN: token,
  };
  const start = async () => {
    const worker = await startLocal(
      crypto.randomUUID(),
      "local@example.com",
      () => {},
      "cloudflare",
      {
        ...env,
        AXIOM_TRACES_URL: `http://127.0.0.1:${address.port}/v1/traces`,
      },
    );
    onTestFinished(() => worker.dispose());
    const url = new URL(telemetryPath, await worker.ready);
    const post = (body: unknown) => fetch(url, { method: "POST", body: JSON.stringify(body) });
    return { url, post };
  };
  async function forwarded(post: (body: unknown) => Promise<Response>, ...next: typeof answers) {
    batches.length = 0;
    answers = next;
    const { status } = await post(batch);
    await expect.poll(() => batches.filter(isWorker)).toHaveLength(1);
    const request = batches.find(isWorker)?.resourceSpans[0]?.scopeSpans[0]?.spans[0];
    return {
      status,
      uploads: batches.filter((data) => !isWorker(data)).length,
      failures: request?.attributes.find(({ key }) => key === "telemetry.forward.failures")?.value,
    };
  }
  return { batches, env, start, forwarded };
}

test(
  "the prod Worker validates uploads before sending desktop OTLP",
  { timeout: 60000 },
  async ({ expect, onTestFinished }) => {
    const { batches, env, start, forwarded } = await startAxiom({ expect, onTestFinished });
    const disabled = await startLocal(
      crypto.randomUUID(),
      "local@example.com",
      () => {},
      "cloudflare",
      env,
    );
    try {
      const response = await fetch(new URL(telemetryPath, await disabled.ready), {
        method: "POST",
        body: JSON.stringify(batch),
      });
      expect(response.status).toBe(200);
    } finally {
      await disabled.dispose();
    }
    expect(batches).toHaveLength(0);

    const { url, post } = await start();

    expect((await post({ ...batch, extra: true })).status).toBe(400);
    expect((await post({ ...batch, spans: [{ ...span, threadId: "private" }] })).status).toBe(400);
    expect((await post({ ...batch, channel: "dev" })).status).toBe(400);
    expect((await post({ ...batch, spans: [] })).status).toBe(400);
    const tooMany = Array.from({ length: 513 }, () => span);
    expect((await post({ ...batch, spans: tooMany })).status).toBe(400);
    expect((await fetch(url, { method: "POST", body: "{" })).status).toBe(400);
    const oversized = "é".repeat(512 * 1024 + 1);
    // The Worker refuses these without reading them to the end, so the client can fail to send the
    // rest before it reads the answer.
    const refused = (sent: Promise<Response>) =>
      sent.then(
        ({ status }) => status,
        (error: { cause?: { code?: string } }) => error.cause?.code,
      );
    expect([413, "EPIPE"]).toContain(await refused(post(oversized)));
    const chunked = { method: "POST", body: new Blob([oversized]).stream(), duplex: "half" };
    expect([413, "EPIPE"]).toContain(await refused(fetch(url, chunked)));
    expect(batches).toHaveLength(0);

    expect((await post(batch)).status).toBe(200);
    await expect.poll(() => batches.length).toBe(2);
    expect(batches[0]?.resourceSpans).toHaveLength(1);
    const desktop = batches[0]?.resourceSpans[0];
    expect(desktop?.resource.attributes).toEqual(
      expect.arrayContaining([
        { key: "service.name", value: { stringValue: "rofoundry-main" } },
        { key: "service.version", value: { stringValue: batch.appVersion } },
        { key: "service.instance.id", value: { stringValue: batch.instanceId } },
        { key: "os.type", value: { stringValue: batch.platform } },
        { key: "rofoundry.release.channel", value: { stringValue: "canary" } },
        { key: "deployment.environment.name", value: { stringValue: "production" } },
      ]),
    );
    expect(desktop?.scopeSpans[0]?.spans).toEqual([
      {
        name: span.name,
        kind: 3,
        traceId: span.traceId,
        spanId: span.spanId,
        parentSpanId: span.parentSpanId,
        startTimeUnixNano: "1800000000000500000",
        endTimeUnixNano: "1800000000001625000",
        attributes: [{ key: "outcome", value: { stringValue: "failure" } }],
        status: { code: 2 },
      },
    ]);
    expect(batches[1]?.resourceSpans[0]?.scopeSpans[0]?.spans[0]?.name).toBe("POST /v1/telemetry");

    expect(await forwarded(post)).toEqual({ status: 200, uploads: 1, failures: undefined });
    expect(await forwarded(post, 503)).toEqual({
      status: 200,
      uploads: 2,
      failures: { stringValue: "503" },
    });
    expect(await forwarded(post, 500, 503)).toEqual({
      status: 502,
      uploads: 2,
      failures: { stringValue: "500,503" },
    });
    expect(await forwarded(post, 401)).toEqual({
      status: 502,
      uploads: 1,
      failures: { stringValue: "401" },
    });
  },
);

test(
  "the prod Worker gives up on an upload that Axiom never answers",
  { timeout: 60000 },
  async ({ expect, onTestFinished }) => {
    const axiom = await startAxiom({ expect, onTestFinished });
    const { post } = await axiom.start();
    const start = Date.now();
    expect(await axiom.forwarded(post, "timeout", "timeout")).toEqual({
      status: 502,
      uploads: 2,
      failures: { stringValue: "timeout,timeout" },
    });
    expect(Date.now() - start).toBeLessThan(10_000);
  },
);

test(
  "without an endpoint the Worker still validates and rate limits each IP",
  { timeout: 60000 },
  async ({ expect, onTestFinished }) => {
    const worker = await startLocal(crypto.randomUUID(), "local@example.com", () => {});
    onTestFinished(() => worker.dispose());
    const url = new URL(telemetryPath, await worker.ready);
    const post = (ip: string, forwarded: string) =>
      fetch(url, {
        method: "POST",
        headers: { "CF-Connecting-IP": ip, "X-Forwarded-For": forwarded },
        body: JSON.stringify(batch),
      });
    expect((await fetch(url, { method: "POST", body: "{}" })).status).toBe(400);
    // Miniflare resets counters at the wall-clock minute boundary.
    async function burst(ip: string) {
      const minute = Math.floor(Date.now() / 60000);
      const responses = await Promise.all(Array.from({ length: 30 }, () => post(ip, "192.0.2.3")));
      expect(responses.every((response) => response.status === 200)).toBe(true);
      const limited = await post(ip, "192.0.2.4");
      return minute === Math.floor(Date.now() / 60000) ? limited : undefined;
    }
    const limited = (await burst("192.0.2.1")) ?? (await burst("192.0.2.2"));
    expect(limited?.status).toBe(429);
    expect(limited?.headers.get("retry-after")).toBe("60");
    expect((await post("192.0.2.5", "192.0.2.3")).status).toBe(200);
  },
);
