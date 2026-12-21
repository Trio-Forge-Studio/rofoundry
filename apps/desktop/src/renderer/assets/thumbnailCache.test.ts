import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cachedThumbnail, modelThumbnailKey, vfxThumbnailKey } from "./thumbnailCache.ts";

const image = "data:image/webp;base64,ZWZmZWN0";
const signal = new AbortController().signal;
const decode = vi.fn();

beforeEach(() => {
  vi.stubGlobal("requestIdleCallback", queueMicrotask);
  vi.stubGlobal(
    "Image",
    class {
      decode = decode;
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it.each(["model", "vfx"])(
  "loads a %s from disk after restart and redraws only changed content",
  async (kind) => {
    const key = (sha256: string) =>
      kind === "model"
        ? modelThumbnailKey({ sha256, generator: "community", mime: "model/fbx" })
        : vfxThumbnailKey(sha256);
    const render = vi.fn(async () => image);
    const request = () => cachedThumbnail(key("first"), signal, render);
    expect(await Promise.all([request(), request()])).toEqual([image, image]);
    expect(render).toHaveBeenCalledTimes(1);
    vi.resetModules();
    const next = await import("./thumbnailCache.ts");
    expect(await next.cachedThumbnail(key("first"), signal, render)).toBe(image);
    expect(render).toHaveBeenCalledTimes(1);
    await next.cachedThumbnail(key("edited"), signal, render);
    expect(render).toHaveBeenCalledTimes(2);
  },
);

it("replaces an unreadable saved image and keeps the queue working after cancellation or failure", async () => {
  const render = vi.fn(async () => image);
  await cachedThumbnail("damaged", signal, render);
  vi.resetModules();
  const next = await import("./thumbnailCache.ts");
  decode.mockRejectedValueOnce(new Error("Bad image"));
  await expect(next.cachedThumbnail("damaged", signal, render)).resolves.toBe(image);
  expect(render).toHaveBeenCalledTimes(2);
  await expect(next.cachedThumbnail("skipped", AbortSignal.abort(), render)).rejects.toThrow();
  expect(render).toHaveBeenCalledTimes(2);
  render.mockRejectedValueOnce(new Error("No WebGL"));
  await expect(next.cachedThumbnail("retry", signal, render)).rejects.toThrow("No WebGL");
  await expect(next.cachedThumbnail("retry", signal, render)).resolves.toBe(image);
});
