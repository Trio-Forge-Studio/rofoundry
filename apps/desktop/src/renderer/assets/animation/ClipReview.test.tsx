// @vitest-environment happy-dom
import { ThreadId, type AnimationUpload } from "@rofoundry/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { UncertainUpload } from "../uncertainUpload.ts";
import { ClipReview, type ReviewApi } from "./ClipReview.tsx";

const threadId = ThreadId.make(crypto.randomUUID());
const file = "salute.animation.json";

function mount(
  creator: Awaited<ReturnType<ReviewApi["creator"]>>,
  clean: (fn: () => void) => void,
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  clean(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const api = {
    creator: vi.fn<ReviewApi["creator"]>(async () => creator),
    uploadAnimation: vi.fn<ReviewApi["uploadAnimation"]>(async () => "789"),
    commentAnimation: vi.fn<ReviewApi["commentAnimation"]>(async () => undefined),
  };
  const show = (sha256: string, roblox?: AnimationUpload) =>
    act(async () =>
      root.render(
        <ClipReview
          threadId={threadId}
          file={file}
          name="Salute"
          sha256={sha256}
          roblox={roblox}
          project="Skyfall"
          api={api}
        />,
      ),
    );
  const button = (label: string) =>
    [...document.querySelectorAll("button")].find(
      ({ textContent }) => textContent.trim() === label,
    );
  const press = (label: string) => act(async () => button(label)!.click());
  return { host, api, show, button, press };
}

it("accepts exactly the clip on screen and asks again once it changes", async ({
  onTestFinished,
}) => {
  const { host, api, show, button, press } = mount({ type: "user", id: "42" }, onTestFinished);
  await show("a");
  expect(host.textContent).toContain("Uploads to Roblox user 42");
  await press("Accept");
  expect(api.uploadAnimation).toHaveBeenCalledWith(
    { threadId, file, sha256: "a" },
    { type: "user", id: "42" },
    "",
    false,
  );
  expect(button("Accept")).toBeUndefined();
  expect(host.querySelector(".motion-accepted")?.textContent).toContain("789");

  await show("b", { animationId: "789", current: false });
  api.uploadAnimation.mockRejectedValueOnce(new Error("Roblox denied the asset upload."));
  await press("Accept");
  expect(host.querySelector("[role=alert]")?.textContent).toBe("Roblox denied the asset upload.");
  expect(button("Accept")?.disabled).toBe(false);

  await show("c", { animationId: "790", current: true });
  expect(button("Accept")).toBeUndefined();
  expect(host.querySelector(".motion-accepted")?.textContent).toContain("790");
});

it("asks where to upload before the project's first Accept", async ({ onTestFinished }) => {
  const { api, show, press } = mount(null, onTestFinished);
  await show("a");
  await press("Accept");
  expect(api.uploadAnimation).not.toHaveBeenCalled();
  expect(document.querySelector("[role=dialog]")?.textContent).toContain("Salute");
});

it("uploads the clip the creator saw even if the agent edits it behind the dialog", async ({
  onTestFinished,
}) => {
  const { api, show, press } = mount(null, onTestFinished);
  await show("a");
  await press("Accept");
  await show("b");
  const id = document.querySelector<HTMLInputElement>("[role=dialog] input[inputmode=numeric]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(id, "42");
    id.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Accept and upload");
  expect(api.uploadAnimation.mock.calls[0]?.[0]).toEqual({ threadId, file, sha256: "a" });
});

it("sends an uncertain upload again only when the creator asks", async ({ onTestFinished }) => {
  const { api, show, button, press } = mount({ type: "user", id: "42" }, onTestFinished);
  await show("a");
  api.uploadAnimation.mockRejectedValueOnce(new UncertainUpload("Check Creator Dashboard."));
  await press("Accept");
  expect(button("Accept")).toBeUndefined();
  await show("b");
  expect(button("Accept")).toBeDefined();
  await show("a");
  await press("Upload again");
  expect(api.uploadAnimation.mock.calls.map(([, , , again]) => again)).toEqual([false, true]);
});
