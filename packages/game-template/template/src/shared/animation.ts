import { KeyframeSequenceProvider, ReplicatedStorage, RunService } from "@rbxts/services";

interface AcceptedAnimation {
  readonly animationId: string;
  readonly sha256: string;
}

const animations = new Map<string, { animation: Animation; loop?: boolean }>();

function animationFor(name: string) {
  const known = animations.get(name);
  if (known) return known;
  const folder = ReplicatedStorage.WaitForChild("Animations");
  const source = RunService.IsStudio() ? folder.FindFirstChild(name) : undefined;
  let id: string;
  let loop: boolean | undefined;
  if (source) {
    assert(
      source.IsA("KeyframeSequence"),
      `Expected a KeyframeSequence at animations/${name}.rbxmx`,
    );
    id = KeyframeSequenceProvider.RegisterKeyframeSequence(source);
    loop = source.Loop;
  } else {
    const upload = folder.FindFirstChild(`${name}.roblox`);
    if (!upload?.IsA("ModuleScript")) {
      warn(`No animation available for ${name}. Check the Studio export or accepted Roblox ID.`);
      return undefined;
    }
    const { animationId } = require(upload) as AcceptedAnimation;
    id = `rbxassetid://${animationId}`;
  }
  const animation = new Instance("Animation");
  animation.Name = name;
  animation.AnimationId = id;
  const entry = { animation, loop };
  animations.set(name, entry);
  return entry;
}

function animatorOf(character: Model): Animator {
  const owner =
    character.FindFirstChildOfClass("Humanoid") ??
    character.FindFirstChildOfClass("AnimationController");
  assert(owner, `${character.Name} has no Humanoid or AnimationController`);
  const existing =
    owner.FindFirstChildOfClass("Animator") ??
    (RunService.IsServer() ? undefined : owner.WaitForChild("Animator", 5));
  if (existing?.IsA("Animator")) return existing;
  const animator = new Instance("Animator");
  animator.Parent = owner;
  return animator;
}

const loaded = new WeakMap<Animator, Map<string, AnimationTrack>>();

/**
 * Plays a local KeyframeSequence in Studio or the accepted Roblox animation by slug.
 * Use the client for its own character and the server for other characters.
 */
export function playAnimation(name: string, character: Model): AnimationTrack | undefined {
  const clip = animationFor(name);
  if (!clip) return undefined;
  const animator = animatorOf(character);
  const tracks = loaded.get(animator) ?? new Map<string, AnimationTrack>();
  loaded.set(animator, tracks);
  const track = tracks.get(name) ?? animator.LoadAnimation(clip.animation);
  tracks.set(name, track);
  if (clip.loop !== undefined) track.Looped = clip.loop;
  track.Priority = Enum.AnimationPriority.Action;
  track.Play();
  return track;
}
