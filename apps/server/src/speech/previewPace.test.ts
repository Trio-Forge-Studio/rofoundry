import { expect, it } from "@effect/vitest";

import { firstPreview, PREVIEW_STEP_SAMPLES, previewDue } from "./previewPace.ts";

it("waits for a second of new audio before the first preview", () => {
  expect(previewDue(firstPreview, PREVIEW_STEP_SAMPLES - 1, 5_000)).toBe(false);
  expect(previewDue(firstPreview, PREVIEW_STEP_SAMPLES, 5_000)).toBe(true);
});

it("waits as long as the last preview took, so previews use at most half the device", () => {
  const pace = { samples: PREVIEW_STEP_SAMPLES, endedAt: 10_000, tookMs: 800 };
  const samples = 3 * PREVIEW_STEP_SAMPLES;
  expect(previewDue(pace, samples, 10_799)).toBe(false);
  expect(previewDue(pace, samples, 10_800)).toBe(true);
  expect(previewDue(pace, 2 * PREVIEW_STEP_SAMPLES - 1, 20_000)).toBe(false);
});
