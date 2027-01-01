// @vitest-environment happy-dom
import type { CommunityItem } from "@rofoundry/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Community } from "./Community.tsx";
import { testAssetsApi } from "./testAssetsApi.ts";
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

/** Stands for the cloud: an action changes what the next browse returns. */
let catalog: CommunityItem[];
const browse = vi.fn<AssetsApi["community"]["browse"]>(async ({ collection }) => ({
  // Copies, so the page cannot see a change before it loads again.
  items: structuredClone(
    catalog.filter(
      ({ status, favorite }) => status === "approved" && (collection !== "favorites" || favorite),
    ),
  ),
  nextOffset: null,
  canReview: false,
}));
const file = vi.fn<AssetsApi["community"]["file"]>(async () => ({ mime: "image/png", data: "" }));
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

/** Shows the collection, opens the first card from the keyboard and forgets the requests so far. */
async function open(items: CommunityItem[], collection?: string) {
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
  expect(file).toHaveBeenCalled();
  const card = button(`Open ${items[0]!.name}`);
  card.focus();
  await click(card);
  browse.mockClear();
  file.mockClear();
}

it("updates only the star of an item when its dialog closes after a favorite", async () => {
  await open([item("Gem"), item("Lake")]);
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
