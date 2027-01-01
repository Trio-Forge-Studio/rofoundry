import { encodeRgbaPng } from "../Png.ts";

const palette = {
  red: [220, 30, 30],
  green: [30, 160, 60],
  blue: [30, 80, 220],
  yellow: [245, 215, 20],
  black: [0, 0, 0],
  white: [255, 255, 255],
} as const;
type Color = keyof typeof palette;
export const names = Object.keys(palette).filter((name): name is Color => name in palette);

/** Four squares in random colors, so an agent cannot name them without seeing the picture. */
export async function picture() {
  const colors = names.toSorted(() => Math.random() - 0.5).slice(0, 4);
  const size = 256;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const quadrant = (y < size / 2 ? 0 : 2) + (x < size / 2 ? 0 : 1);
      pixels.set([...palette[colors[quadrant]!], 255], (y * size + x) * 4);
    }
  return { colors, data: (await encodeRgbaPng(size, size, pixels)).toString("base64") };
}
