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

/** Previews from a Worker that answers when the test says so, on a fake clock. */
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
    closed: () => boolean;
    answer: (mime?: string) => void;
    send: (start: number, end: number) => void;
    finish: () => void;
    drop: () => void;
  }[] = [];
  const { community } = make({
    origin: "https://cloud.example",
    store: { read: Effect.succeed("session"), write: () => Effect.void, remove: Effect.void },
    request: (input, init) =>
      new Promise((resolve, reject) => {
        const id = new URL(input instanceof Request ? input.url : input).pathname.split("/").at(-1);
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
          closed: () => closed,
          answer: (mime = item.mime) =>
            resolve(
              new Response(stream, {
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
  return {
    requests,
    wait,
    preview: async () => {
      const controller = new AbortController();
      const result = Effect.runPromise(
        community
          .preview(randomUUID())
          .pipe(Effect.match({ onSuccess: () => "loaded", onFailure: ({ message }) => message })),
        { signal: controller.signal },
      ).catch(() => "cancelled");
      await wait(0);
      return { result, cancel: () => controller.abort(), request: requests.at(-1)! };
    },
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

it("stops a download that is silent for 15 seconds and starts the next one", async () => {
  const { preview, requests, wait } = fixture();
  const { request, result } = await preview();
  await preview();
  await preview();
  expect(requests).toHaveLength(2);
  request.answer();
  request.send(0, 20);
  await wait(15);
  expect(await result).toBe(invalid);
  expect(request.closed()).toBe(true);
  await vi.waitFor(() => expect(requests).toHaveLength(3));
});

it("reports a dropped download and starts the next one", async () => {
  const { preview, requests, wait } = fixture();
  const { request, result } = await preview();
  await preview();
  await preview();
  request.answer();
  request.send(0, 20);
  await wait(1);
  request.drop();
  expect(await result).toBe(invalid);
  await vi.waitFor(() => expect(requests).toHaveLength(3));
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
  wrong.request.answer("audio/mpeg");
  expect(await wrong.result).toBe(invalid);
  await vi.waitFor(() => expect(cancelled.request.closed()).toBe(true));
  await vi.waitFor(() => expect(wrong.request.closed()).toBe(true));
  expect(vi.getTimerCount()).toBe(0);
});
