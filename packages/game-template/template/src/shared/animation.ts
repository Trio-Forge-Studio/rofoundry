import { KeyframeSequenceProvider, ReplicatedStorage, RunService } from "@rbxts/services";

/** The upload that the hub records at animations/<slug>.roblox.json when it publishes. */
interface UploadedAnimation {
  readonly animationId: string;
  readonly sha256: string;
}

interface Clip {
  readonly animation: Animation;
  /** Set in Studio. An upload carries both itself. */
  readonly source?: { readonly loop: boolean; readonly priority: Enum.AnimationPriority };
}
const animations = new Map<string, Clip>();

function animationFor(name: string) {
  const known = animations.get(name);
  if (known) return known;
  const folder = ReplicatedStorage.WaitForChild("Animations");
  const source = RunService.IsStudio() ? folder.FindFirstChild(name) : undefined;
  let id: string;
  let settings: Clip["source"];
  if (source) {
    assert(
      source.IsA("KeyframeSequence"),
      `Expected a KeyframeSequence at animations/${name}.rbxmx`,
    );
    id = KeyframeSequenceProvider.RegisterKeyframeSequence(source);
    settings = { loop: source.Loop, priority: source.Priority };
  } else {
    const upload = folder.FindFirstChild(`${name}.roblox`);
    if (!upload?.IsA("ModuleScript")) {
      warn(`No animation named ${name}. Build it with art_build.`);
      return undefined;
    }
    const { animationId } = require(upload) as UploadedAnimation;
    id = `rbxassetid://${animationId}`;
  }
  const animation = new Instance("Animation");
  animation.Name = name;
  animation.AnimationId = id;
  const entry: Clip = { animation, source: settings };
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
 * Plays an animation by slug. Studio plays the file of this worktree and a published game plays its
 * upload. The clip's own priority applies unless you pass one. Name moments of a clip with marker()
 * in Blender, then listen with track.GetMarkerReachedSignal(name).
 * Use the client for its own character and the server for other characters.
 */
export function playAnimation(
  name: string,
  character: Model,
  priority?: Enum.AnimationPriority,
): AnimationTrack | undefined {
  const clip = animationFor(name);
  if (!clip) return undefined;
  const animator = animatorOf(character);
  const tracks = loaded.get(animator) ?? new Map<string, AnimationTrack>();
  loaded.set(animator, tracks);
  const track = tracks.get(name) ?? animator.LoadAnimation(clip.animation);
  tracks.set(name, track);
  if (clip.source) track.Looped = clip.source.loop;
  const chosen = priority ?? clip.source?.priority;
  if (chosen) track.Priority = chosen;
  track.Play();
  return track;
}
