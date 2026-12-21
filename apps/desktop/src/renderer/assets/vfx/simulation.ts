import {
  particleBirths,
  type Vfx,
  type VfxBeam,
  type VfxParticles,
  type VfxTrail,
} from "@rofoundry/contracts";

type Vector = readonly [number, number, number];
type Sequence<T> = readonly (readonly [number, T])[];

export type FramePoint = Readonly<{
  position: Vector;
  color: string;
  opacity: number;
  size: number;
  rotation: number;
}>;

export type LayerFrame = readonly FramePoint[];

const empty: LayerFrame = [];
const radians = Math.PI / 180;

const mix = (from: number, to: number, t: number) => from + (to - from) * t;

function mixVector(from: Vector, to: Vector, t: number): Vector {
  return [mix(from[0], to[0], t), mix(from[1], to[1], t), mix(from[2], to[2], t)];
}

function sample<T>(
  sequence: Sequence<T>,
  t: number,
  interpolate: (from: T, to: T, fraction: number) => T,
): T {
  let low = 0;
  let high = sequence.length - 1;
  if (t <= 0) return sequence[low]![1];
  if (t >= 1) return sequence[high]![1];
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (sequence[middle]![0] <= t) low = middle;
    else high = middle;
  }
  const [start, from] = sequence[low]!;
  const [end, to] = sequence[high]!;
  return interpolate(from, to, (t - start) / (end - start));
}

function keyTimes(...sequences: readonly Sequence<unknown>[]): number[] {
  return [...new Set(sequences.flatMap((sequence) => sequence.map(([t]) => t)))].toSorted(
    (a, b) => a - b,
  );
}

function colorSampler(sequence: Sequence<string>) {
  const channels = sequence.map(([t, hex]): readonly [number, Vector] => {
    const rgb = Number.parseInt(hex.slice(1), 16);
    return [t, [rgb >>> 16, (rgb >>> 8) & 255, rgb & 255]];
  });
  return (t: number) => {
    const [red, green, blue] = sample(channels, t, mixVector);
    const rgb = (Math.round(red) << 16) | (Math.round(green) << 8) | Math.round(blue);
    return `#${rgb.toString(16).padStart(6, "0")}`;
  };
}

function normalize([x, y, z]: Vector): Vector {
  const scale = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  const length = Math.hypot(x / scale, y / scale, z / scale);
  return [x / scale / length, y / scale / length, z / scale / length];
}

function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// Mulberry32 gives each layer a reproducible stream of samples.
function randomStream(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 0x100000000;
  };
}

type Birth = Readonly<{
  time: number;
  lifetime: number;
  velocity: Vector;
  rotation: number;
  rotSpeed: number;
}>;

function prepareBirths(layer: VfxParticles, seed: number, layerIndex: number): readonly Birth[] {
  const random = randomStream(seed + Math.imul(layerIndex, 0x9e3779b9));
  const range = ([min, max]: readonly [number, number]) => mix(min, max, random());
  const forward = normalize(layer.direction);
  const right = normalize(
    Math.abs(forward[1]) < 0.999 ? cross([0, 1, 0], forward) : cross([1, 0, 0], forward),
  );
  const up = cross(forward, right);
  const cone = Math.cos(layer.spread * radians);
  return Array.from({ length: particleBirths(layer) }, (_, index): Birth => {
    const time =
      index < layer.burst ? layer.start : layer.start + (index + 1 - layer.burst) / layer.rate;
    const axial = mix(1, cone, random());
    const radial = Math.sqrt(1 - axial * axial);
    const azimuth = random() * 2 * Math.PI;
    const x = radial * Math.cos(azimuth);
    const y = radial * Math.sin(azimuth);
    const speed = range(layer.speed);
    const component = (axis: 0 | 1 | 2) =>
      (right[axis] * x + up[axis] * y + forward[axis] * axial) * speed;
    return {
      time,
      lifetime: range(layer.lifetime),
      velocity: [component(0), component(1), component(2)],
      rotation: range(layer.rotation) * radians,
      rotSpeed: range(layer.rotSpeed) * radians,
    };
  });
}

function firstBirthAfter(births: readonly Birth[], time: number, age = 0): number {
  let low = 0;
  let high = births.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (births[middle]!.time + age <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

function positionAt(
  origin: Vector,
  velocity: Vector,
  acceleration: Vector,
  drag: number,
  age: number,
): Vector {
  // Integrate dv/dt = acceleration - drag * v. The series avoids cancellation near zero drag.
  const exponent = drag * age;
  const useSeries = exponent < 1e-4;
  const speedFactor = useSeries
    ? age * (1 - exponent / 2 + exponent ** 2 / 6)
    : -Math.expm1(-exponent) / drag;
  const accelerationFactor = useSeries
    ? age ** 2 * (0.5 - exponent / 6 + exponent ** 2 / 24)
    : (age - speedFactor) / drag;
  return [
    origin[0] + velocity[0] * speedFactor + acceleration[0] * accelerationFactor,
    origin[1] + velocity[1] * speedFactor + acceleration[1] * accelerationFactor,
    origin[2] + velocity[2] * speedFactor + acceleration[2] * accelerationFactor,
  ];
}

export function visitParticleBounds(
  effect: Vfx,
  include: (position: Vector, radius: number) => void,
): void {
  for (const [index, layer] of effect.layers.entries()) {
    if (layer.kind !== "particles") continue;
    const drag = Math.LN2 * layer.drag;
    for (const birth of prepareBirths(layer, effect.seed, index)) {
      const end = Math.min(effect.duration - birth.time, birth.lifetime);
      const progress = end / birth.lifetime;
      let size = sample(layer.size, progress, mix);
      for (const [t, diameter] of layer.size) {
        if (t > progress) break;
        size = Math.max(size, diameter);
      }
      const radius = size / 2;
      include(layer.position, radius);
      include(positionAt(layer.position, birth.velocity, layer.acceleration, drag, end), radius);
      for (const axis of [0, 1, 2] as const) {
        const undamped = -birth.velocity[axis] / layer.acceleration[axis];
        if (!(undamped > 0)) continue;
        // The turning point satisfies exp(drag * age) = 1 + drag * undamped.
        const scaled = drag * undamped;
        const age = scaled === 0 ? undamped : Math.log1p(scaled) / drag;
        if (age > 0 && age < end)
          include(
            positionAt(layer.position, birth.velocity, layer.acceleration, drag, age),
            radius,
          );
      }
    }
  }
}

function particles(layer: VfxParticles, births: readonly Birth[]) {
  const colorAt = colorSampler(layer.color);
  const drag = Math.LN2 * layer.drag;
  return (time: number): LayerFrame => {
    const start = firstBirthAfter(births, time, layer.lifetime[1]);
    const end = firstBirthAfter(births, time);
    const points: FramePoint[] = [];
    for (let index = start; index < end; index++) {
      const birth = births[index]!;
      if (time >= birth.time + birth.lifetime) continue;
      const age = time - birth.time;
      const progress = age / birth.lifetime;
      points.push({
        position: positionAt(layer.position, birth.velocity, layer.acceleration, drag, age),
        color: colorAt(progress),
        opacity: 1 - sample(layer.transparency, progress, mix),
        size: sample(layer.size, progress, mix),
        rotation: birth.rotation + birth.rotSpeed * age,
      });
    }
    return points.length > 0 ? points : empty;
  };
}

function beam(layer: VfxBeam) {
  const colorAt = colorSampler(layer.color);
  const points = keyTimes(layer.color, layer.transparency).map((t): FramePoint => ({
    position: mixVector(layer.from, layer.to, t),
    color: colorAt(t),
    opacity: 1 - sample(layer.transparency, t, mix),
    size: mix(layer.width0, layer.width1, t),
    rotation: 0,
  }));
  return (time: number): LayerFrame => (time >= layer.start && time < layer.end ? points : empty);
}

function trail(layer: VfxTrail) {
  const interval = layer.end - layer.start;
  const colorAt = colorSampler(layer.color);
  const ages = keyTimes(layer.color, layer.transparency, layer.width);
  const pathTimes = layer.path.map(([t]) => t);
  return (time: number): LayerFrame => {
    if (time <= layer.start || time >= layer.end + layer.lifetime) return empty;
    const elapsed = time - layer.start;
    const head = Math.min(elapsed / interval, 1);
    const tail = Math.max((elapsed - layer.lifetime) / interval, 0);
    if (tail >= head) return empty;
    const times = new Set([head, tail]);
    for (const t of pathTimes) if (t > tail && t < head) times.add(t);
    for (const age of ages) {
      const t = (elapsed - age * layer.lifetime) / interval;
      if (t > tail && t < head) times.add(t);
    }
    return [...times]
      .toSorted((a, b) => b - a)
      .map((t) => {
        const age = (elapsed - t * interval) / layer.lifetime;
        return {
          position: sample(layer.path, t, mixVector),
          color: colorAt(age),
          opacity: 1 - sample(layer.transparency, age, mix),
          size: sample(layer.width, age, mix),
          rotation: 0,
        };
      });
  };
}

export function simulate(effect: Vfx): (time: number) => readonly LayerFrame[] {
  const layers = effect.layers.map((layer, index) => {
    if (layer.kind === "particles")
      return particles(layer, prepareBirths(layer, effect.seed, index));
    if (layer.kind === "beam") return beam(layer);
    return trail(layer);
  });
  const blank = layers.map(() => empty);
  let previousTime = Number.NaN;
  let previousFrame: readonly LayerFrame[] = blank;
  return (time) => {
    if (!(time >= 0 && time <= effect.duration)) return blank;
    if (time !== previousTime) {
      previousFrame = layers.map((layer) => layer(time));
      previousTime = time;
    }
    return previousFrame;
  };
}
