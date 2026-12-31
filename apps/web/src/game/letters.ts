import { context2d } from "./canvas.ts";

const FONT = "'Bricolage Grotesque', 'Arial Black', sans-serif";
/** How opaque a pixel must be, out of 255, to become a block. */
const SOLID = 118;

export interface Lettering {
  /** One block each, counted from the bottom left corner. */
  cells: { x: number; y: number }[];
  w: number;
  h: number;
}

/** Turns words into blocks, `size` blocks to the em. */
export function letters(text: string, size: number): Lettering {
  const canvas = document.createElement("canvas");
  const context = context2d(canvas, { willReadFrequently: true });
  const setFont = () => {
    context.font = `800 ${size}px ${FONT}`;
    context.letterSpacing = "1px";
  };

  setFont();
  const width = Math.ceil(context.measureText(text).width) + 4;
  const height = Math.ceil(size * 1.35);
  // Resizing the canvas resets its font.
  canvas.width = width;
  canvas.height = height;
  setFont();
  context.textBaseline = "alphabetic";
  context.fillText(text, 2, size);

  const { data } = context.getImageData(0, 0, width, height);
  const cells: Lettering["cells"] = [];
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (let row = 0; row < height; row++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(row * width + x) * 4 + 3] ?? 0;
      if (alpha <= SOLID) continue;
      const y = size - row;
      cells.push({ x, y });
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
  }
  if (!cells.length) return { cells, w: 1, h: 1 };
  for (const cell of cells) {
    cell.x -= left;
    cell.y -= bottom;
  }
  return { cells, w: right - left + 1, h: top - bottom + 1 };
}
