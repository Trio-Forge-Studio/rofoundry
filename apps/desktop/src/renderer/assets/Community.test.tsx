// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import type { CommunityItem } from "@rofoundry/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Community } from "./Community.tsx";
import { testAssetsApi } from "./testAssetsApi.ts";
import { imageThumbnailKey, keepThumbnail, readThumbnail } from "./thumbnailCache.ts";
import type { AssetsApi } from "./useAssets.ts";

const item = (name: string, fields: Partial<CommunityItem> = {}): CommunityItem => ({
  id: name,
  kind: "image",
  name,
  tags: "",
  mime: "image/png",
  bytes: 42,
  sha256: "a".repeat(64),
  createdAt: "2027-01-01T10:00:00Z",
  status: "approved",
  mine: false,
  favorite: false,
  reported: false,
  uses: 1,
  ...fields,
});

const chunk = (name: string) => [0, 0, 0, 0, ...new TextEncoder().encode(name), 0, 0, 0, 0];
const png = (...chunks: string[]) =>
  btoa(String.fromCharCode(137, 80, 78, 71, 13, 10, 26, 10, ...chunks.flatMap(chunk)));
const data = png("IHDR", "IDAT");
const original = "data:image/png;base64," + data;
const small = "data:image/webp;base64," + btoa("small");

/** Stands for the cloud: an action changes what the next browse returns. */
let catalog: CommunityItem[];
const browse = vi.fn<AssetsApi["community"]["browse"]>(async ({ collection }) => ({
  // Copies, so the page cannot see a change before it loads again.
  items: structuredClone(
    catalog.filter(({ status, favorite, mine, reported }) => {
      if (collection === "mine") return mine;
      if (collection === "review") return reported;
      return status === "approved" && (collection !== "favorites" || favorite);
    }),
  ),
  nextOffset: null,
  canReview: true,
}));
const file = vi.fn<AssetsApi["community"]["file"]>(async () => ({ mime: "image/png", data }));
const decode = vi.fn(async () => undefined);
const action = vi.fn<AssetsApi["community"]["action"]>();
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Every card is on screen.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      readonly observe: () => void;
      constructor(seen: (entries: { isIntersecting: boolean }[]) => void) {
        this.observe = () => queueMicrotask(() => seen([{ isIntersecting: true }]));
      }
      disconnect() {}
    },
  );
  // Electron has it. Node does not yet.
  Object.assign(Uint8Array, {
    fromBase64: (text: string) => Uint8Array.from(atob(text), (byte) => byte.charCodeAt(0)),
  });
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      decode = decode;
    },
  );
  action.mockImplementation(async (input) => {
    const changed = catalog.find(({ id }) => id === input.id)!;
    if (input.action === "favorite") Object.assign(changed, { favorite: input.value });
    else if (input.action === "report") Object.assign(changed, { reported: true });
    else Object.assign(changed, { status: "withdrawn" });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  file.mockReset();
});

/** Long enough for a reload, which waits for a timer, and for the dialog to return the focus. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
const click = async (target: HTMLElement) => {
  await act(async () => target.click());
  await settle();
};
const button = (text: string, within = "") => {
  const found = [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find(
    (element) =>
      (element.getAttribute("aria-label") ?? element.textContent).trim().startsWith(text),
  );
  if (!found) throw new Error(`No button "${text}"`);
  return found;
};
const inDialog = (text: string) => click(button(text, "[role=dialog]"));
const cards = () =>
  [...document.querySelectorAll("button[aria-label^=Open]")].map((card) =>
    card.getAttribute("aria-label"),
  );
const starred = (name: string) =>
  button(`Open ${name}`).querySelector("[aria-label=Favorites]") !== null;

const signal = new AbortController().signal;
const saved = ({ sha256 }: CommunityItem) => readThumbnail(imageThumbnailKey(sha256));
const save = ({ sha256 }: CommunityItem) =>
  keepThumbnail(imageThumbnailKey(sha256), signal, async () => small);
/** Resolves once the copies that wait to be written are on disk. */
const written = () => keepThumbnail("", signal, async () => undefined);
const unique = (name: string, fields: Partial<CommunityItem> = {}) =>
  item(name, { sha256: crypto.randomUUID().replaceAll("-", "").repeat(2), ...fields });
/** Waits up to a second. `vi.waitFor` would start an `act` while another one runs. */
async function shows(...sources: string[]) {
  const shown = () => [...document.querySelectorAll("img")].map(({ src }) => src);
  const wait = async (turns: number): Promise<void> => {
    if (!turns || shown().join() === sources.join()) return;
    await settle();
    await wait(turns - 1);
  };
  await wait(20);
  expect(shown()).toEqual(sources);
}

/** Stands for the browser's image code, which happy-dom lacks. Returns the sizes it drew. */
function canDraw(width: number, height: number) {
  const drawn: [number, number][] = [];
  vi.stubGlobal("createImageBitmap", async () => ({ width, height, close: vi.fn() }));
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(...size: [number, number]) {
        drawn.push(size);
      }
      getContext = () => ({ drawImage: vi.fn() });
      convertToBlob = async ({ type }: { type: string }) => new Blob(["small"], { type });
    },
  );
  return drawn;
}

async function show(items: CommunityItem[], collection?: string) {
  catalog = items;
  await act(async () =>
    root.render(
      <Community
        api={testAssetsApi({
          community: { browse, file, action, add: vi.fn(), importWorktree: vi.fn() },
        })}
        projectName="Skyfall"
        onImported={vi.fn()}
      />,
    ),
  );
  await settle();
  if (collection) await click(button(collection));
}

/** Shows the collection, opens the first card from the keyboard and forgets the requests so far. */
async function open(items: CommunityItem[], collection?: string) {
  await show(items, collection);
  await vi.waitFor(() => expect(file).toHaveBeenCalled());
  await settle();
  const card = button(`Open ${items[0]!.name}`);
  card.focus();
  await click(card);
  browse.mockClear();
  file.mockClear();
}

it("updates only the star of an item when its dialog closes after a favorite", async () => {
  const gem = item("Gem");
  await open([gem, item("Lake")]);
  // No saved copy can answer in place of a request.
  expect(await saved(gem)).toBeUndefined();
  await inDialog("Add favorite");
  await inDialog("Close");
  expect(document.querySelector("[role=dialog]")).toBeNull();
  expect(browse).not.toHaveBeenCalled();
  expect(file).not.toHaveBeenCalled();
  expect([starred("Gem"), starred("Lake")]).toEqual([true, false]);
  expect(document.activeElement).toBe(button("Open Gem"));
});

it("leaves the star as it was when the favorite fails", async () => {
  action.mockRejectedValueOnce(new Error("offline"));
  await open([item("Gem", { favorite: true })]);
  await inDialog("Remove favorite");
  expect(document.querySelector("[role=alert]")?.textContent).toBe("offline");
  expect(button("Remove favorite", "[role=dialog]").getAttribute("aria-pressed")).toBe("true");
  await inDialog("Close");
  expect(browse).not.toHaveBeenCalled();
  expect(starred("Gem")).toBe(true);
});

it("reloads the favorites only when the item has left them", async () => {
  await open([item("Gem", { favorite: true }), item("Lake", { favorite: true })], "Favorites");
  await inDialog("Remove favorite");
  await inDialog("Add favorite");
  await inDialog("Close");
  expect(browse).not.toHaveBeenCalled();

  await click(button("Open Gem"));
  await inDialog("Remove favorite");
  expect(browse).not.toHaveBeenCalled();
  await inDialog("Close");
  expect(browse).toHaveBeenCalledOnce();
  expect(cards()).toEqual(["Open Lake"]);
});

it("reloads the page after a report or a withdrawal", async () => {
  await open([item("Gem"), item("Lake", { mine: true })]);
  await inDialog("Report");
  await inDialog("Report");
  expect(browse).toHaveBeenCalledOnce();
  expect(button("Open Gem").textContent).toContain("Reported");

  await click(button("Open Lake"));
  await inDialog("Withdraw");
  await inDialog("Withdraw");
  expect(browse).toHaveBeenCalledTimes(2);
  expect(cards()).toEqual(["Open Gem"]);
});

it("shows an image again without a download", async () => {
  const drawn = canDraw(2048, 1024);
  const gem = unique("Gem");
  await show([gem]);
  await shows(original);
  await written();
  expect(file).toHaveBeenCalledOnce();
  expect(drawn).toEqual([[512, 256]]);

  await click(button("My contributions"));
  await click(button("Community"));
  await shows(small);
  expect(file).toHaveBeenCalledOnce();
});

it("downloads missing images in parallel and cancels them when the page closes", async () => {
  file.mockImplementation(() => new Promise(() => {}));
  await show([unique("Gem"), unique("Lake"), unique("Star")]);
  await vi.waitFor(() => expect(file).toHaveBeenCalledTimes(3));
  await click(button("My contributions"));
  expect(file.mock.calls.map(([, request]) => request?.aborted)).toEqual([true, true, true]);
});

it("opens the original in the dialog and keeps the small copy on screen until it arrives", async () => {
  const gem = unique("Gem");
  await save(gem);
  await show([gem]);
  await shows(small);
  expect(file).not.toHaveBeenCalled();
  const arrival = Promise.withResolvers<{ mime: "image/png"; data: string }>();
  file.mockImplementation(() => arrival.promise);
  await click(button("Open Gem"));
  await shows(small, small);
  arrival.resolve({ mime: "image/png", data });
  await shows(original, original);
  expect(file).toHaveBeenCalledOnce();
});

it.each(["pending", "rejected", "withdrawn"] as const)(
  "keeps no copy of a %s image and removes an earlier one",
  async (status) => {
    const drawn = canDraw(300, 200);
    const gem = unique("Gem", { status, mine: true });
    await save(gem);
    await show([gem], "My contributions");
    await shows(original);
    await written();
    expect(await saved(gem)).toBeUndefined();
    expect(drawn).toEqual([]);
  },
);

it("removes the copy of an image that its owner withdraws", async () => {
  canDraw(300, 200);
  const gem = unique("Gem", { mine: true });
  await open([gem]);
  await written();
  expect(await saved(gem)).toBe(small);
  await inDialog("Withdraw");
  await inDialog("Withdraw");
  await written();
  expect(await saved(gem)).toBeUndefined();
});

it("shows a reviewer the original of a reported image", async () => {
  const gem = unique("Gem", { reported: true });
  await save(gem);
  await show([gem]);
  await shows(small);
  await click(button("Review"));
  await shows(original);
});

it("downloads an image whose copy is damaged", async () => {
  const gem = unique("Gem");
  await save(gem);
  decode.mockRejectedValueOnce(new Error("Bad image"));
  await show([gem]);
  await shows(original);
  expect(file).toHaveBeenCalledOnce();
});

it("still shows an image that it cannot copy, and copies the next one", async () => {
  const drawn = canDraw(300, 200);
  const [gem, lake] = [unique("Gem"), unique("Lake")];
  const draw = createImageBitmap;
  vi.stubGlobal("createImageBitmap", vi.fn(draw).mockRejectedValueOnce(new Error("Unreadable")));
  await show([gem, lake]);
  await shows(original, original);
  await written();
  expect([await saved(gem), await saved(lake)]).toEqual([undefined, small]);
  expect(drawn).toEqual([[300, 200]]);
});

it("keeps no still copy of an animated image", async () => {
  const drawn = canDraw(300, 200);
  const animated = png("IHDR", "acTL", "IDAT");
  file.mockResolvedValueOnce({ mime: "image/png", data: animated });
  const gem = unique("Gem");
  await show([gem]);
  await shows("data:image/png;base64," + animated);
  await written();
  expect(await saved(gem)).toBeUndefined();
  expect(drawn).toEqual([]);
});
