import { ReplicatedStorage, RunService, Workspace } from "@rbxts/services";

type Vector = readonly [number, number, number];
type Range = readonly [number, number];
type Sequence<T> = readonly (readonly [number, T])[];

interface Layer {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly color: Sequence<string>;
  readonly transparency: Sequence<number>;
  readonly lightEmission?: number;
}

interface Particles extends Layer {
  readonly kind: "particles";
  readonly position: Vector;
  readonly direction: Vector;
  readonly spread: number;
  readonly burst: number;
  readonly rate: number;
  readonly lifetime: Range;
  readonly speed: Range;
  readonly acceleration: Vector;
  readonly drag: number;
  readonly size: Sequence<number>;
  readonly rotation: Range;
  readonly rotSpeed: Range;
  readonly texture: keyof typeof TEXTURES;
}

interface Line extends Layer {
  readonly kind: "beam";
  readonly from: Vector;
  readonly to: Vector;
  readonly width0: number;
  readonly width1: number;
}

interface Path extends Layer {
  readonly kind: "trail";
  readonly path: Sequence<Vector>;
  readonly lifetime: number;
  readonly width: Sequence<number>;
}

interface Effect {
  readonly duration: number;
  readonly layers: readonly (Particles | Line | Path)[];
}

type Step = (elapsed: number) => void;

// Every Roblox client ships these images, so an effect needs no upload.
const TEXTURES = {
  glow: "rbxasset://textures/particles/explosion01_implosion_main.dds",
  spark: "rbxasset://textures/particles/sparkles_main.dds",
  smoke: "rbxasset://textures/particles/smoke_main.dds",
  ring: "rbxasset://textures/ui/AvatarExperience/GlowRing.png",
  disc: "rbxasset://textures/whiteCircle.png",
};

const vector = ([x, y, z]: Vector) => new Vector3(x, y, z);
const range = ([min, max]: Range) => new NumberRange(min, max);
const numbers = (keys: Sequence<number>, scale = 1) =>
  new NumberSequence(keys.map(([time, value]) => new NumberSequenceKeypoint(time, value * scale)));
const colors = (keys: Sequence<string>) =>
  new ColorSequence(
    keys.map(([time, value]) => new ColorSequenceKeypoint(time, Color3.fromHex(value))),
  );

function style(instance: ParticleEmitter | Beam | Trail, layer: Layer) {
  instance.Name = layer.name;
  instance.Enabled = false;
  instance.Color = colors(layer.color);
  instance.Transparency = numbers(layer.transparency);
  instance.LightEmission = layer.lightEmission ?? 0;
  instance.LightInfluence = 0;
}

function attach(anchor: BasePart, position: Vector) {
  const attachment = new Instance("Attachment");
  attachment.Position = vector(position);
  attachment.Parent = anchor;
  return attachment;
}

const active = (layer: Layer, elapsed: number) => elapsed >= layer.start && elapsed < layer.end;

function particles(layer: Particles, anchor: BasePart): Step {
  const attachment = attach(anchor, layer.position);
  const position = attachment.Position;
  attachment.CFrame = CFrame.lookAt(position, position.add(vector(layer.direction).Unit));
  const emitter = new Instance("ParticleEmitter");
  style(emitter, layer);
  emitter.Texture = TEXTURES[layer.texture];
  emitter.EmissionDirection = Enum.NormalId.Front;
  emitter.SpreadAngle = new Vector2(layer.spread, layer.spread);
  emitter.Rate = layer.rate;
  emitter.Lifetime = range(layer.lifetime);
  emitter.Speed = range(layer.speed);
  emitter.Acceleration = anchor.CFrame.VectorToWorldSpace(vector(layer.acceleration));
  emitter.Drag = layer.drag;
  // A file gives the sprite's diameter. Roblox draws a sprite twice as wide as its Size.
  emitter.Size = numbers(layer.size, 0.5);
  if (layer.texture === "spark") emitter.Squash = new NumberSequence(1);
  emitter.Rotation = range(layer.rotation);
  emitter.RotSpeed = range(layer.rotSpeed);
  emitter.Parent = attachment;
  let burst = layer.burst;
  return (elapsed) => {
    emitter.Enabled = layer.rate > 0 && active(layer, elapsed);
    if (burst === 0 || elapsed < layer.start) return;
    emitter.Emit(burst);
    burst = 0;
  };
}

function beam(layer: Line, anchor: BasePart): Step {
  const line = new Instance("Beam");
  style(line, layer);
  line.Attachment0 = attach(anchor, layer.from);
  line.Attachment1 = attach(anchor, layer.to);
  line.Width0 = layer.width0;
  line.Width1 = layer.width1;
  line.Segments = 32;
  line.FaceCamera = true;
  line.Parent = anchor;
  return (elapsed) => {
    line.Enabled = active(layer, elapsed);
  };
}

function sample<T, V>(
  keys: Sequence<T>,
  time: number,
  mix: (from: T, to: T, fraction: number) => V,
): V {
  for (let index = 1; index < keys.size(); index++) {
    const [to, target] = keys[index];
    if (time > to) continue;
    const [from, origin] = keys[index - 1];
    return mix(origin, target, (time - from) / (to - from));
  }
  const last = keys[keys.size() - 1][1];
  return mix(last, last, 0);
}

const pointAt = (path: Sequence<Vector>, time: number) =>
  sample(path, time, (from, to, fraction) => vector(from).Lerp(vector(to), fraction));
const numberAt = (keys: Sequence<number>, time: number) =>
  sample(keys, time, (from, to, fraction) => from + (to - from) * fraction);
const colorAt = (keys: Sequence<string>, time: number) =>
  sample(keys, time, (from, to, fraction) =>
    Color3.fromHex(from).Lerp(Color3.fromHex(to), fraction),
  );

/** Whether the path turns by more than the ribbon's width between two frames at 60 per second. */
function outrunsFrames(layer: Path, width: number): boolean {
  const frame = 1 / 60 / (layer.end - layer.start);
  return layer.path.some(([time, position]) => {
    const before = math.floor(time / frame) * frame;
    const from = pointAt(layer.path, before);
    const to = pointAt(layer.path, before + frame);
    const straight = from.Lerp(to, math.clamp((time - before) / frame, 0, 1));
    return vector(position).sub(straight).Magnitude > width;
  });
}

/** A trail gains one segment per frame. Lightning turns faster, so each of its segments is a beam. */
function bolt(layer: Path, anchor: BasePart): Step {
  const points = layer.path.map(([time, position]) => ({
    at: layer.start + time * (layer.end - layer.start),
    attachment: attach(anchor, position),
  }));
  const segments = points.mapFiltered((from, index) => {
    const to = points[index + 1];
    if (!to) return undefined;
    const line = new Instance("Beam");
    style(line, layer);
    line.Attachment0 = from.attachment;
    line.Attachment1 = to.attachment;
    line.Segments = 1;
    line.FaceCamera = true;
    line.Parent = anchor;
    return { from: from.at, to: to.at, line };
  });
  return (elapsed) => {
    for (const { from, to, line } of segments) {
      const older = (elapsed - from) / layer.lifetime;
      const newer = (elapsed - to) / layer.lifetime;
      line.Enabled = newer >= 0 && older < 1;
      if (!line.Enabled) continue;
      line.Width0 = numberAt(layer.width, older);
      line.Width1 = numberAt(layer.width, newer);
      line.Color = new ColorSequence(colorAt(layer.color, older), colorAt(layer.color, newer));
      line.Transparency = new NumberSequence(
        numberAt(layer.transparency, older),
        numberAt(layer.transparency, newer),
      );
    }
  };
}

function trail(layer: Path, anchor: BasePart): Step {
  let width = 0;
  for (const [, value] of layer.width) width = math.max(width, value);
  if (outrunsFrames(layer, width)) return bolt(layer, anchor);
  const side = new Vector3(0, width / 2, 0);
  const upper = attach(anchor, [0, 0, 0]);
  const lower = attach(anchor, [0, 0, 0]);
  const ribbon = new Instance("Trail");
  style(ribbon, layer);
  ribbon.Attachment0 = upper;
  ribbon.Attachment1 = lower;
  ribbon.Lifetime = layer.lifetime;
  ribbon.WidthScale = numbers(layer.width, width > 0 ? 1 / width : 0);
  ribbon.MinLength = 0;
  ribbon.FaceCamera = true;
  ribbon.Parent = anchor;
  return (elapsed) => {
    const time = math.clamp((elapsed - layer.start) / (layer.end - layer.start), 0, 1);
    const position = pointAt(layer.path, time);
    upper.Position = position.add(side);
    lower.Position = position.sub(side);
    ribbon.Enabled = active(layer, elapsed);
  };
}

function build(layer: Particles | Line | Path, anchor: BasePart): Step {
  if (layer.kind === "particles") return particles(layer, anchor);
  if (layer.kind === "beam") return beam(layer, anchor);
  return trail(layer, anchor);
}

function load(name: string): Effect {
  const source = ReplicatedStorage.WaitForChild("Vfx").FindFirstChild(`${name}.vfx`);
  assert(source?.IsA("ModuleScript"), `No effect at vfx/${name}.vfx.json`);
  return require(source) as Effect;
}

/**
 * Plays vfx/<name>.vfx.json once at a point, or in the orientation of a CFrame. Call it on the
 * client. The returned function stops the effect early.
 */
export function playVfx(name: string, at: Vector3 | CFrame): () => void {
  const effect = load(name);
  const anchor = new Instance("Part");
  anchor.Name = `Vfx ${name}`;
  anchor.Anchored = true;
  anchor.CanCollide = false;
  anchor.CanQuery = false;
  anchor.CanTouch = false;
  anchor.CastShadow = false;
  anchor.Transparency = 1;
  anchor.Size = Vector3.one;
  anchor.CFrame = typeIs(at, "Vector3") ? new CFrame(at) : at;
  const steps = effect.layers.map((layer) => build(layer, anchor));
  anchor.Parent = Workspace;

  const started = os.clock();
  const connection = RunService.PreRender.Connect(() => {
    const elapsed = os.clock() - started;
    if (elapsed >= effect.duration) return stop();
    for (const step of steps) step(elapsed);
  });
  function stop() {
    connection.Disconnect();
    anchor.Destroy();
  }
  return stop;
}
