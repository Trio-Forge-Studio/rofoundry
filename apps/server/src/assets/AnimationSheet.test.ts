import type { AnimationClip } from "@rofoundry/contracts";
import { expect, it } from "vitest";
import { animationSheet, sheetTimes } from "./AnimationSheet.ts";
import { decodePng } from "./ImagePng.ts";

const wave: AnimationClip = {
  version: 1,
  name: "Wave",
  rig: "R6",
  duration: 2,
  loop: false,
  tracks: [
    {
      joint: "Right Arm",
      keys: [
        { time: 0, rotation: [0, 0, 0] },
        { time: 0.1, rotation: [0, 0, 180] },
      ],
    },
  ],
};

it("shows a brief key between the first and last pose", () => {
  const times = sheetTimes(wave);
  expect(times).toHaveLength(8);
  expect(times).toContain(0.1);
  expect(times[0]).toBe(0);
  expect(times.at(-1)).toBe(2);
});

it("spreads the moments when many keys crowd together", () => {
  const keys = Array.from({ length: 20 }, (_, i) => ({
    time: 0.8 + i / 100,
    rotation: [i, 0, 0] as const,
  }));
  const times = sheetTimes({ ...wave, tracks: [{ joint: "Head", keys }] });
  expect(times.filter((time) => time < 0.8).length).toBeGreaterThanOrEqual(2);
  expect(times.filter((time) => time > 1).length).toBeGreaterThanOrEqual(2);
});

it("draws the front and then the right side, with a raised right arm above its rest", async () => {
  const { png, times } = await animationSheet(wave);
  const { width, height, pixels } = decodePng(png)!;
  expect([width, height]).toEqual([1030, 1030]);
  /** Mean column, top row and size of the orange or the blue limbs in a cell. */
  const limbs = (cell: number, side: "right" | "left") => {
    const [left, top] = [(cell % 4) * 258, Math.floor(cell / 4) * 258];
    let [x, highest, count] = [0, 256, 0];
    for (let row = 0; row < 256; row++)
      for (let column = 0; column < 256; column++) {
        const i = ((top + row) * width + left + column) * 4;
        const [red, green, blue] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
        // The head is yellow, so its green is close to its red.
        if (side === "right" ? red < blue + 60 || green > red * 0.7 : blue < red + 60) continue;
        x += column;
        highest = Math.min(highest, row);
        count++;
      }
    return { x: x / count, highest, count };
  };
  // Seen from the front, the rig's right arm is on the viewer's left.
  expect(limbs(0, "right").x).toBeLessThan(limbs(0, "left").x);
  expect(limbs(times.indexOf(0.1), "right").highest).toBeLessThan(limbs(0, "right").highest - 10);
  // From the right side, the right limbs hide the left ones.
  expect(limbs(8, "right").count).toBeGreaterThan(5 * limbs(8, "left").count);
});
