export type Vector = readonly [number, number, number];

const fieldOfView = 38;
const slope = Math.tan((fieldOfView * Math.PI) / 360);

export const background = [16, 21, 33] as const;

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (v: Vector): Vector => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const round = (value: number) => Math.round(value * 100) / 100;

export interface Bounds {
  readonly low: number[];
  readonly high: number[];
}
export const emptyBounds = (): Bounds => ({
  low: [Infinity, Infinity, Infinity],
  high: [-Infinity, -Infinity, -Infinity],
});
export function include({ low, high }: Bounds, position: Vector, reach = 0) {
  for (const axis of [0, 1, 2] as const) {
    low[axis] = Math.min(low[axis]!, position[axis] - reach);
    high[axis] = Math.max(high[axis]!, position[axis] + reach);
  }
}

/** Frames the bounds from the given direction, which points from the target to the camera. */
export function sheetCamera(
  { low, high }: Bounds,
  direction: Vector,
  cell: { readonly width: number; readonly height: number },
) {
  const back = unit(direction);
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  const middle = (axis: 0 | 1 | 2) =>
    Number.isFinite(low[axis]) ? (low[axis]! + high[axis]!) / 2 : 0;
  const target: Vector = [middle(0), middle(1), middle(2)];
  const radius = Math.max(0.5, ...low.map((from, axis) => (high[axis]! - from) / 2 || 0));
  const distance = (radius * 1.14) / slope;
  const project = (position: Vector) => {
    const offset: Vector = [
      position[0] - target[0],
      position[1] - target[1],
      position[2] - target[2],
    ];
    const depth = distance - dot(offset, back);
    // Pixels per stud at this depth.
    const scale = cell.height / (2 * slope * depth);
    return {
      depth,
      scale,
      x: cell.width / 2 + dot(offset, right) * scale,
      y: cell.height / 2 - dot(offset, up) * scale,
    };
  };
  const from = back.map((axis, i) => round(target[i]! + axis * distance));
  return { target, radius, project, pose: { from, at: target.map(round), fieldOfView } };
}

/** The smallest of 1, 2, 5, 10, 20... that keeps the ground readable. */
export function gridSpacing(radius: number) {
  const power = 10 ** Math.floor(Math.log10(radius / 4));
  return [1, 2, 5, 10].map((step) => step * power).find((step) => step >= radius / 4)!;
}

/** The lines of a ground grid around the target. */
export function groundGrid({ target, radius }: { target: Vector; radius: number }) {
  const spacing = gridSpacing(radius);
  const count = Math.ceil((radius * 1.5) / spacing);
  const extent = count * spacing;
  const x = Math.round(target[0] / spacing) * spacing;
  const z = Math.round(target[2] / spacing) * spacing;
  return Array.from({ length: 2 * count + 1 }, (_, i) => (i - count) * spacing).flatMap(
    (offset): (readonly [Vector, Vector])[] => [
      [
        [x + offset, 0, z - extent],
        [x + offset, 0, z + extent],
      ],
      [
        [x - extent, 0, z + offset],
        [x + extent, 0, z + offset],
      ],
    ],
  );
}
