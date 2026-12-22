import * as Schema from "effect/Schema";

const bounded = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.isBetween({ minimum, maximum }));
const unit = bounded(0, 1);
const size = bounded(0, 256);
const time = bounded(0, 15);
const lifetime = bounded(0.001, 15);
const coordinate = bounded(-1000, 1000);
const vector = Schema.Tuple([coordinate, coordinate, coordinate]);
const name = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(80));

// Roblox accepts at most 20 keypoints in a NumberSequence or ColorSequence.
function sequence<S extends Schema.Top>(value: S, max = 20) {
  return Schema.Array(Schema.Tuple([unit, value])).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(max),
    Schema.makeFilter(
      (points) =>
        (points[0]?.[0] === 0 &&
          points.at(-1)?.[0] === 1 &&
          points.every(([t], i) => !i || t > points[i - 1]![0])) ||
        "Keypoint times must increase strictly from 0 to 1",
    ),
  );
}

function range(value: typeof lifetime) {
  return Schema.Tuple([value, value]).check(
    Schema.makeFilter(([min, max]) => min <= max || "Range minimum exceeds maximum"),
  );
}

const layerFields = {
  name,
  start: time,
  end: time,
  color: sequence(Schema.String.check(Schema.isPattern(/^#[a-fA-F0-9]{6}$/))),
  transparency: sequence(unit),
  lightEmission: Schema.optionalKey(unit),
};
const degrees = bounded(-3600, 3600);
const particles = Schema.Struct({
  ...layerFields,
  kind: Schema.Literal("particles"),
  position: vector,
  direction: vector.check(
    Schema.makeFilter((v) => Math.hypot(...v) > 0.000001 || "Direction must be nonzero"),
  ),
  spread: bounded(0, 180),
  burst: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4096 })),
  // Roblox caps an emitter at 400 particles per second.
  rate: bounded(0, 400),
  lifetime: range(lifetime),
  speed: range(coordinate),
  acceleration: vector,
  drag: bounded(0, 100),
  size: sequence(size),
  rotation: range(degrees),
  rotSpeed: range(degrees),
  texture: Schema.Literals(["glow", "spark", "smoke", "ring", "disc"]),
});
const beam = Schema.Struct({
  ...layerFields,
  kind: Schema.Literal("beam"),
  from: vector,
  to: vector,
  width0: size,
  width1: size,
});
const trail = Schema.Struct({
  ...layerFields,
  kind: Schema.Literal("trail"),
  path: sequence(vector, 128),
  lifetime,
  width: sequence(size),
});
const vfxLayer = Schema.Union([particles, beam, trail]);
export type VfxParticles = typeof particles.Type;
export type VfxBeam = typeof beam.Type;
export type VfxTrail = typeof trail.Type;
export type VfxLayer = typeof vfxLayer.Type;

export function particleBirths(layer: VfxParticles) {
  const intervals = (layer.end - layer.start) * layer.rate;
  return layer.burst + Math.max(0, Math.ceil(intervals - 1e-10) - 1);
}

export const Vfx = Schema.Struct({
  version: Schema.Literal(1),
  name,
  duration: bounded(0.1, 15),
  seed: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xffffffff })),
  layers: Schema.Array(vfxLayer).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
}).check(
  Schema.makeFilter(({ layers, duration }) => {
    const names = new Set<string>();
    let births = 0;
    for (const layer of layers) {
      if (names.has(layer.name)) return "Duplicate layer name " + layer.name;
      names.add(layer.name);
      if (layer.start >= layer.end || layer.end > duration)
        return layer.name + " requires start < end ≤ duration";
      if (layer.kind === "particles") births += particleBirths(layer);
      if (births > 4096) return layer.name + " exceeds the effect budget of 4096 particles";
    }
    return true;
  }),
);
export type Vfx = typeof Vfx.Type;
export const VfxEntry = Schema.Union([
  Schema.Struct({ file: Schema.String, effect: Vfx }),
  Schema.Struct({ file: Schema.String, error: Schema.String }),
]);
export type VfxEntry = typeof VfxEntry.Type;
export const decodeVfx = Schema.decodeUnknownSync(Schema.fromJsonString(Vfx), {
  onExcessProperty: "error",
});
export { exampleVfx, vfxGuideExample } from "./vfxExample.ts";
