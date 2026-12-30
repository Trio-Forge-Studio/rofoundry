// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { TitleTooltips } from "./titleTooltips.tsx";

function mount() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = (title?: string) =>
    act(() =>
      root.render(
        <>
          <button title={title}>
            <span>icon</span>
          </button>
          <p>text</p>
          <TitleTooltips />
        </>,
      ),
    );
  onTestFinished(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const hover = (selector: string) =>
    act(async () => {
      host
        .querySelector(selector)!
        .dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      await vi.advanceTimersByTimeAsync(1000);
    });
  return {
    render,
    hover,
    title: () => host.querySelector("button")!.getAttribute("title"),
    tooltip: () => document.querySelector("[data-slot=tooltip-content][data-open]")?.textContent,
  };
}

it("shows a title in the app's tooltip and keeps Chromium's away until the pointer leaves", async () => {
  const { render, hover, title, tooltip } = mount();
  render("Mute");
  await hover("span");
  expect(tooltip()).toBe("Mute");
  expect(title()).toBe("");

  await hover("p");
  expect(tooltip()).toBeUndefined();
  expect(title()).toBe("Mute");
});

it("follows a title that changes or goes away during the hover", async () => {
  const { render, hover, title, tooltip } = mount();
  render("Mute");
  await hover("span");
  render("Unmute");
  await hover("span");
  expect(tooltip()).toBe("Unmute");
  expect(title()).toBe("");

  render(undefined);
  await hover("p");
  expect(tooltip()).toBeUndefined();
  expect(title()).toBeNull();
});
