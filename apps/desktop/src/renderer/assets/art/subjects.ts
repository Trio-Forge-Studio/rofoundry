import type { ArtEntry } from "@rofoundry/contracts";

export const mannequins = ["R6", "R15"] as const;
export const isMannequin = (name: string) => mannequins.some((rig) => rig === name);

/** Something that can stand on the stage, with the clips that its skeleton can play. */
export type Subject = {
  id: string;
  name: string;
  rig: string;
  /** Absent for a mannequin, and for a clip whose model is not in this worktree. */
  model?: ArtEntry;
  body: { file: string; sha256: string };
  joints?: readonly string[];
  clips: readonly ArtEntry[];
  /** Clips made for an earlier skeleton of this model. */
  outdated: readonly ArtEntry[];
};

export const motionKinds = ["calm", "moving", "loop", "action"] as const;
export type MotionKind = (typeof motionKinds)[number];
export function motionKind({ priority, loop }: ArtEntry): MotionKind {
  if (priority === "Idle") return "calm";
  if (priority === "Movement") return "moving";
  return priority === undefined && loop ? "loop" : "action";
}

export function listSubjects(entries: readonly ArtEntry[]) {
  const all = entries
    .filter((entry) => entry.kind === "animation")
    .toSorted(
      (a, b) =>
        motionKinds.indexOf(motionKind(a)) - motionKinds.indexOf(motionKind(b)) ||
        a.name.localeCompare(b.name),
    );
  const playable = (rig: string) =>
    rig === "Static" ? [] : all.filter((clip) => clip.rig === rig);
  const models = entries
    .filter((entry) => entry.kind === "model")
    .map((model): Subject => ({
      id: model.file,
      name: model.name,
      rig: model.rig,
      model,
      body: model,
      joints: model.joints,
      clips: playable(model.rig),
      outdated: all.filter((clip) => clip.model === model.file && clip.rig !== model.rig),
    }));
  const alone = all.filter(
    (clip) =>
      !isMannequin(clip.rig) &&
      !models.some(({ id, rig }) => rig === clip.rig || id === clip.model),
  );
  // The preview of a clip contains the model that it was made on.
  const orphans = alone
    .filter((clip, index) => alone.findIndex(({ rig }) => rig === clip.rig) === index)
    .map((clip): Subject => ({
      id: clip.file,
      name: clip.name,
      rig: clip.rig,
      body: clip,
      joints: clip.joints,
      clips: playable(clip.rig),
      outdated: [],
    }));
  const presets = mannequins.map((rig): Subject => ({
    id: rig,
    name: rig,
    rig,
    body: { file: rig, sha256: "" },
    clips: playable(rig),
    outdated: [],
  }));
  return { own: [...models, ...orphans], presets };
}

/** “Rex, tail swipe” is “Tail swipe” next to “Rex” or “Rex, the green dragon”. */
export function shortName(clip: string, model: string) {
  const [head = model] = model.split(/\s*[,:;·–—(]|\s-\s/u);
  if (!clip.toLowerCase().startsWith(head.toLowerCase())) return clip;
  const after = clip.slice(head.length);
  // “Rexford” is another name.
  if (!/^[\s,:;·–—-]/u.test(after)) return clip;
  const rest = after.replace(/^[\s,:;·–—-]+/u, "");
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : clip;
}

/** “LeftWing_Finger1” reads “Left wing finger 1”. */
export function partLabel(name: string) {
  const words = name
    .replace(/[\s_.-]+/g, " ")
    .replace(/(\p{Ll}|\d)(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
