import { createHash, randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { make } from "../account/Account.ts";
import { encodePng } from "./ImagePng.ts";

const data = encodePng({ width: 1, height: 1, pixels: new Uint8Array(4) });
const item = {
  name: "Gem",
  tags: "",
  kind: "icon",
  mime: "image/png",
  bytes: data.length,
  sha256: createHash("sha256").update(data).digest("hex"),
  createdAt: new Date().toISOString(),
  status: "approved",
  mine: false,
  favorite: false,
  reported: false,
  uses: 0,
};
const unreachable = "The community library is unavailable. Try again when online.";
const invalid = "The community library returned an invalid response.";

/** Previews and imports from a Worker that answers when the test says so, on a fake clock. */
function fixture() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  // The fake clock does not drive the real signal.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const requests: {
    url: string;
    closed: () => boolean;
    answer: (change?: { mime?: string; status?: number }) => void;
    send: (start: number, end: number) => void;
    finish: () => void;
    drop: () => void;
  }[] = [];
  const { community } = make({
    origin: "https://cloud.example",
    store: { read: Effect.succeed("session"), write: () => Effect.void, remove: Effect.void },
    request: (input, init) =>
      new Promise((resolve, reject) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const id = url.pathname.split("/").at(-1);
        let closed = false;
        let body!: ReadableStreamDefaultController<Uint8Array>;
        const stream = new ReadableStream<Uint8Array>({
          start: (controller) => void (body = controller),
          cancel: () => void (closed = true),
        });
        init?.signal?.addEventListener("abort", () => {
          closed = true;
          body.error(init.signal?.reason);
          reject(init.signal?.reason);
        });
        requests.push({
          url: url.href,
          closed: () => closed,
          answer: ({ mime = item.mime, status = 200 } = {}) =>
            resolve(
              new Response(stream, {
                status,
                headers: {
                  "content-type": mime,
                  "content-length": String(item.bytes),
                  "x-community-item": encodeURIComponent(JSON.stringify({ ...item, id })),
                },
              }),
            ),
          send: (start, end) => body.enqueue(data.subarray(start, end)),
          finish: () => body.close(),
          drop: () => body.error(new Error("The connection dropped.")),
        });
      }),
  });
  const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
  async function begin<A, E extends Error>(download: (id: string) => Effect.Effect<A, E>) {
    const controller = new AbortController();
    const id = randomUUID();
    const result = Effect.runPromise(
      download(id).pipe(
        Effect.match({ onSuccess: () => "loaded", onFailure: ({ message }) => message }),
      ),
      { signal: controller.signal },
    ).catch(() => "cancelled");
    await wait(0);
    return { id, result, cancel: () => controller.abort(), request: requests.at(-1)! };
  }
  const preview = () => begin(community.preview);
  return {
    requests,
    wait,
    preview,
    /** Starts previews in order, like the cards of a grid. */
    grid: (size: number) => Promise.all(Array.from({ length: size }, preview)),
    startImport: () => begin((id) => community.importWorktree("unused", id, "vfx")),
  };
}

it("completes a slow download while its bytes keep arriving", async () => {
  const { preview, wait } = fixture();
  const { request, result } = await preview();
  await wait(14);
  request.answer();
  await wait(14);
  request.send(0, 20);
  await wait(14);
  request.send(20, 40);
  await wait(14);
  request.send(40, data.length);
  request.finish();
  expect(await result).toBe("loaded");
  expect(vi.getTimerCount()).toBe(0);
});

it("gives up when the headers take 15 seconds", async () => {
  const { preview, wait } = fixture();
  const { request, result } = await preview();
  await wait(14);
  expect(request.closed()).toBe(false);
  await wait(1);
  expect(await result).toBe(unreachable);
  expect(request.closed()).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("stops a download that is silent for 15 seconds", async () => {
  const { preview, wait } = fixture();
  const { request, result } = await preview();
  request.answer();
  request.send(0, 20);
  await wait(15);
  expect(await result).toBe(invalid);
  expect(request.closed()).toBe(true);
});

it("closes a download that is cancelled or has the wrong type", async () => {
  const { preview, wait } = fixture();
  const cancelled = await preview();
  cancelled.request.answer();
  cancelled.request.send(0, 20);
  await wait(1);
  cancelled.cancel();
  expect(await cancelled.result).toBe("cancelled");
  const wrong = await preview();
  wrong.request.answer({ mime: "audio/mpeg" });
  expect(await wrong.result).toBe(invalid);
  await wait(0);
  expect(cancelled.request.closed()).toBe(true);
  expect(wrong.request.closed()).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("downloads four previews at a time until the grid is complete", async () => {
  const { grid, requests } = fixture();
  const cards = await grid(12);
  const finish = (from: number, to: number) => {
    for (const request of requests.slice(from, to)) {
      request.answer();
      request.send(0, data.length);
      request.finish();
    }
  };
  expect(requests).toHaveLength(4);
  finish(0, 1);
  await vi.waitFor(() => expect(requests).toHaveLength(5));
  finish(1, 5);
  await vi.waitFor(() => expect(requests).toHaveLength(9));
  finish(5, 9);
  await vi.waitFor(() => expect(requests).toHaveLength(12));
  finish(9, 12);
  expect(await Promise.all(cards.map(({ result }) => result))).toEqual(Array(12).fill("loaded"));
});

it("starts an import while previews wait, and runs two imports at a time", async () => {
  const { grid, requests, startImport } = fixture();
  await grid(12);
  await startImport();
  const { request, result } = await startImport();
  await startImport();
  expect(requests).toHaveLength(6);
  request.answer({ status: 404 });
  await result;
  await vi.waitFor(() => expect(requests).toHaveLength(7));
  expect(requests.filter(({ url }) => url.endsWith("?intent=import"))).toHaveLength(3);
});

it("sends no request for a preview that is cancelled while it waits", async () => {
  const { grid, requests } = fixture();
  const cards = await grid(6);
  cards[4]!.cancel();
  requests[0]!.answer({ status: 404 });
  await vi.waitFor(() => expect(requests).toHaveLength(5));
  expect(requests[4]!.url).toMatch(cards[5]!.id);
});

it("gives the place of a preview that ends early to the next one", async () => {
  const { grid, requests, wait } = fixture();
  const cards = await grid(8);
  for (const request of requests.slice(0, 3)) {
    request.answer();
    request.send(0, 20);
  }
  await wait(1);
  cards[0]!.cancel();
  await vi.waitFor(() => expect(requests).toHaveLength(5));
  requests[1]!.drop();
  expect(await cards[1]!.result).toBe(invalid);
  await vi.waitFor(() => expect(requests).toHaveLength(6));
  requests[3]!.answer({ status: 429 });
  expect(await cards[3]!.result).toMatch("Too many community requests.");
  await vi.waitFor(() => expect(requests).toHaveLength(7));
  // The third one has been silent since its first bytes.
  await wait(14);
  expect(await cards[2]!.result).toBe(invalid);
  await vi.waitFor(() => expect(requests).toHaveLength(8));
});
