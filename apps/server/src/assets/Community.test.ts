import { createHash, randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { type CommunityItem, communityPath } from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { expect, it, onTestFinished, vi } from "vitest";
import { communityLibrary } from "./Community.ts";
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
} satisfies Omit<CommunityItem, "id">;

/** The library on a cloud where every download stays open after its first bytes until the test ends it. */
function fixture() {
  const requests: {
    path: string;
    closed: () => boolean;
    finish: () => void;
    fail: () => void;
  }[] = [];
  let status = 200;
  const library = communityLibrary((path) =>
    Effect.sync(() => {
      const id = new URL(path, "https://cloud.example").pathname.slice(communityPath.length + 1);
      const close = vi.fn();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(data.subarray(0, 8));
          requests.push({
            path,
            closed: () => close.mock.calls.length > 0,
            finish: () => {
              controller.enqueue(data.subarray(8));
              controller.close();
            },
            fail: () => controller.error(new Error("The connection dropped.")),
          });
        },
        cancel: close,
      });
      return new Response(body, {
        status,
        headers: {
          "content-type": item.mime,
          "content-length": String(item.bytes),
          "x-community-item": encodeURIComponent(JSON.stringify({ ...item, id })),
        },
      });
    }),
  );
  function start<A, E>(download: (id: string) => Effect.Effect<A, E>) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    onTestFinished(cancel);
    const id = randomUUID();
    return {
      id,
      cancel,
      exit: Effect.runPromiseExit(download(id), { signal: controller.signal }),
    };
  }
  const settled = async (kind: "preview" | "import") => {
    // Long enough for a request that should not start to start.
    await setTimeout(20);
    return requests.filter(({ path }) => path.endsWith("?intent=import") === (kind === "import"));
  };
  return {
    settled,
    respondWith: (next: number) => (status = next),
    preview: () => start(library.preview),
    importEffect: () => start((id) => library.importWorktree("unused", id, "vfx")),
  };
}

it("downloads four previews at a time until the grid is complete", async () => {
  const { preview, settled } = fixture();
  const grid = Array.from({ length: 12 }, preview);
  const first = await settled("preview");
  expect(first).toHaveLength(4);
  first[0]!.finish();
  const second = await settled("preview");
  expect(second).toHaveLength(5);
  for (const request of second.slice(1)) request.finish();
  for (const request of (await settled("preview")).slice(5)) request.finish();
  for (const request of (await settled("preview")).slice(9)) request.finish();
  expect((await Promise.all(grid.map(({ exit }) => exit))).every(Exit.isSuccess)).toBe(true);
});

it("starts an import while previews wait, and runs two imports at a time", async () => {
  const { preview, importEffect, settled } = fixture();
  Array.from({ length: 12 }, preview);
  await settled("preview");
  Array.from({ length: 3 }, importEffect);
  const imports = await settled("import");
  expect(imports).toHaveLength(2);
  imports[0]!.fail();
  expect(await settled("import")).toHaveLength(3);
  expect(await settled("preview")).toHaveLength(4);
});

it("closes a cancelled download and gives its place to the next preview", async () => {
  const { preview, settled } = fixture();
  const grid = Array.from({ length: 5 }, preview);
  const [request] = await settled("preview");
  grid[0]!.cancel();
  const requests = await settled("preview");
  expect(requests).toHaveLength(5);
  expect(request!.closed()).toBe(true);
  expect(requests.slice(1).some(({ closed }) => closed())).toBe(false);
});

it("sends no request for a preview cancelled while it waits", async () => {
  const { preview, settled } = fixture();
  const grid = Array.from({ length: 6 }, preview);
  const [request] = await settled("preview");
  grid[4]!.cancel();
  request!.finish();
  const requests = await settled("preview");
  expect(requests).toHaveLength(5);
  expect(requests[4]!.path).toBe(`${communityPath}/${grid[5]!.id}`);
});

it("frees the place of a preview that fails or is refused", async () => {
  const { preview, respondWith, settled } = fixture();
  const grid = Array.from({ length: 5 }, preview);
  const [request] = await settled("preview");
  respondWith(429);
  request!.fail();
  // The fifth starts in the freed place, and its 429 frees it again for the sixth.
  await grid[4]!.exit;
  respondWith(200);
  const next = preview();
  const requests = await settled("preview");
  expect(requests).toHaveLength(6);
  requests[5]!.finish();
  expect(Exit.isFailure(await grid[0]!.exit)).toBe(true);
  expect(Exit.isFailure(await grid[4]!.exit)).toBe(true);
  expect(Exit.isSuccess(await next.exit)).toBe(true);
});
