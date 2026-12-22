import { KeyframeSequenceProvider, ReplicatedStorage, RunService } from "@rbxts/services";

type Vector = readonly [number, number, number];

interface Key {
  readonly time: number;
  readonly rotation: Vector;
  readonly position?: Vector;
}

interface Clip {
  readonly rig: "R6" | "R15";
  readonly duration: number;
  readonly loop: boolean;
  readonly tracks: readonly { readonly joint: string; readonly keys: readonly Key[] }[];
}

const ROOT = "HumanoidRootPart";

const CHILDREN: Record<Clip["rig"], Record<string, readonly string[] | undefined>> = {
  R6: {
    [ROOT]: ["Torso"],
    Torso: ["Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"],
  },
  R15: {
    [ROOT]: ["LowerTorso"],
    LowerTorso: ["UpperTorso", "LeftUpperLeg", "RightUpperLeg"],
    UpperTorso: ["Head", "LeftUpperArm", "RightUpperArm"],
    LeftUpperArm: ["LeftLowerArm"],
    LeftLowerArm: ["LeftHand"],
    RightUpperArm: ["RightLowerArm"],
    RightLowerArm: ["RightHand"],
    LeftUpperLeg: ["LeftLowerLeg"],
    LeftLowerLeg: ["LeftFoot"],
    RightUpperLeg: ["RightLowerLeg"],
    RightLowerLeg: ["RightFoot"],
  },
};

// R6 motors are turned at rest. The clip uses the rig's own axes, so turn each key to match.
const TORSO = CFrame.fromMatrix(
  Vector3.zero,
  new Vector3(-1, 0, 0),
  new Vector3(0, 0, 1),
  new Vector3(0, 1, 0),
);
const LEFT = CFrame.Angles(0, -math.pi / 2, 0);
const RIGHT = CFrame.Angles(0, math.pi / 2, 0);
const R6_MOTORS: Record<string, CFrame | undefined> = {
  Torso: TORSO,
  Head: TORSO,
  "Left Arm": LEFT,
  "Left Leg": LEFT,
  "Right Arm": RIGHT,
  "Right Leg": RIGHT,
};

function offset({ rotation: [x, y, z], position }: Key): CFrame {
  const turn = CFrame.Angles(math.rad(x), math.rad(y), math.rad(z));
  return position ? new CFrame(...position).mul(turn) : turn;
}

function offsetAt(keys: readonly Key[], time: number): CFrame {
  const index = keys.findIndex((key) => key.time >= time);
  if (index < 0) return offset(keys[keys.size() - 1]);
  const after = keys[index];
  if (index === 0) return offset(after);
  const before = keys[index - 1];
  const alpha = (time - before.time) / (after.time - before.time);
  return offset(before).Lerp(offset(after), alpha);
}

function buildSequence(clip: Clip): KeyframeSequence {
  const tracks = new Map(clip.tracks.map(({ joint, keys }) => [joint, keys] as const));
  const times = new Set([0, clip.duration]);
  for (const { keys } of clip.tracks) for (const { time } of keys) times.add(time);

  function pose(name: string, time: number): Pose {
    const item = new Instance("Pose");
    item.Name = name;
    const keys = tracks.get(name);
    if (keys) {
      const motor = (clip.rig === "R6" && R6_MOTORS[name]) || CFrame.identity;
      item.CFrame = motor.Inverse().mul(offsetAt(keys, time)).mul(motor);
    }
    for (const child of CHILDREN[clip.rig][name] ?? []) item.AddSubPose(pose(child, time));
    return item;
  }

  const sequence = new Instance("KeyframeSequence");
  sequence.Loop = clip.loop;
  for (const time of times) {
    const frame = new Instance("Keyframe");
    frame.Time = time;
    frame.AddPose(pose(ROOT, time));
    sequence.AddKeyframe(frame);
  }
  return sequence;
}

function load(name: string): Clip {
  const source = ReplicatedStorage.WaitForChild("Animations").FindFirstChild(`${name}.animation`);
  assert(source?.IsA("ModuleScript"), `No clip at animations/${name}.animation.json`);
  return require(source) as Clip;
}

const animations = new Map<string, Animation>();

/** Studio plays the file itself. A published game can only play the upload the creator accepted. */
function animationFor(name: string, clip: Clip): Animation | undefined {
  const known = animations.get(name);
  if (known) return known;
  const animation = new Instance("Animation");
  animation.Name = name;
  if (RunService.IsStudio()) {
    animation.AnimationId = KeyframeSequenceProvider.RegisterKeyframeSequence(buildSequence(clip));
  } else {
    const upload = ReplicatedStorage.WaitForChild("Animations").FindFirstChild(`${name}.roblox`);
    if (!upload?.IsA("ModuleScript")) {
      warn(`The animation ${name} was never accepted, so it has no Roblox ID.`);
      return undefined;
    }
    const { animationId } = require(upload) as { readonly animationId: string };
    animation.AnimationId = `rbxassetid://${animationId}`;
  }
  animations.set(name, animation);
  return animation;
}

function animatorOf(character: Model): Animator {
  const humanoid = character.FindFirstChildOfClass("Humanoid");
  const owner = humanoid ?? character.FindFirstChildOfClass("AnimationController");
  assert(owner, `${character.Name} has no Humanoid or AnimationController`);
  const existing =
    owner.FindFirstChildOfClass("Animator") ??
    // Only the server's Animator replicates, so give it time to arrive.
    (RunService.IsServer() ? undefined : owner.WaitForChild("Animator", 5));
  if (existing?.IsA("Animator")) return existing;
  const animator = new Instance("Animator");
  animator.Parent = owner;
  return animator;
}

// An Animator holds at most 256 tracks, so play the same one again.
const loaded = new WeakMap<Animator, Map<string, AnimationTrack>>();

/**
 * Plays animations/<name>.animation.json on a rig and returns its track. Call it on the client for
 * the player's own character, and on the server for any other rig. Returns undefined in a published
 * game while the creator has not accepted the clip.
 */
export function playAnimation(name: string, character: Model): AnimationTrack | undefined {
  const clip = load(name);
  // A published game plays the upload, which can be older than the file.
  const inStudio = RunService.IsStudio();
  const rig = character.FindFirstChildOfClass("Humanoid")?.RigType.Name ?? clip.rig;
  assert(!inStudio || rig === clip.rig, `${character.Name} is not an ${clip.rig} rig`);
  const animator = animatorOf(character);
  const animation = animationFor(name, clip);
  if (!animation) return undefined;
  const tracks = loaded.get(animator) ?? new Map<string, AnimationTrack>();
  loaded.set(animator, tracks);
  const track = tracks.get(name) ?? animator.LoadAnimation(animation);
  tracks.set(name, track);
  if (inStudio) track.Looped = clip.loop;
  track.Priority = Enum.AnimationPriority.Action;
  track.Play();
  return track;
}
