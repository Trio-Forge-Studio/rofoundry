import { exampleVfx, type Vfx } from "@rofoundry/contracts";
import { expect, it } from "vitest";
import { decodePng } from "./ImagePng.ts";
import { vfxSheet } from "./VfxSheet.ts";

const flash = (start: number, direction: number): Vfx["layers"][number] => ({
  name: `Flash ${direction}`,
  kind: "particles",
  start,
  end: start + 0.05,
  position: [direction, 0, 0],
  direction: [0, 1, 0],
  spread: 0,
  burst: 1,
  rate: 0,
  lifetime: [0.05, 0.05],
  speed: [0, 0],
  acceleration: [0, 0, 0],
  drag: 0,
  size: [
    [0, 1],
    [1, 1],
  ],
  rotation: [0, 0],
  rotSpeed: [0, 0],
  texture: "disc",
  color: [
    [0, "#ff0000"],
    [1, "#ff0000"],
  ],
  transparency: [
    [0, 0],
    [1, 0],
  ],
});

/** Mean x of the red pixels in a cell, or undefined when the cell has none. */
async function redIn(effect: Vfx, cell: number) {
  const { png } = await vfxSheet(effect);
  const { width, pixels } = decodePng(png)!;
  const left = (cell % 4) * 258;
  const top = Math.floor(cell / 4) * 194;
  let sum = 0;
  let count = 0;
  for (let y = 0; y < 192; y++)
    for (let x = 0; x < 256; x++) {
      const i = ((top + y) * width + left + x) * 4;
      if (pixels[i]! < 200 || pixels[i + 1]! > 60) continue;
      sum += x;
      count++;
    }
  return count ? sum / count : undefined;
}

it("shows a flash that falls between the even moments, and keeps +X on the right", async () => {
  const effect: Vfx = {
    version: 1,
    name: "Flashes",
    duration: 8,
    seed: 1,
    layers: [flash(1, -2), flash(5, 2)],
  };
  const { times } = await vfxSheet(effect);
  expect(times).toHaveLength(10);
  const [first, second] = [1, 5].map((start) =>
    times.findIndex((t) => t >= start && t < start + 0.06),
  );
  expect(await redIn(effect, first!)).toBeLessThan(128);
  expect(await redIn(effect, second!)).toBeGreaterThan(128);
  expect(await redIn(effect, 0)).toBeUndefined();
});

it("draws every layer kind at a size an agent can read", async () => {
  const { png, times } = await vfxSheet(exampleVfx);
  const { width, height } = decodePng(png)!;
  expect([width, height]).toEqual([1030, 386]);
  expect(times).toHaveLength(8);
  expect(png.length).toBeLessThan(1024 * 1024);
});
