import * as Schema from "effect/Schema";

export const animationParts = {
  R6: ["Torso", "Head", "Left Arm", "Right Arm", "Left Leg", "Right Leg"],
  R15: [
    "LowerTorso",
    "UpperTorso",
    "Head",
    "LeftUpperArm",
    "LeftLowerArm",
    "LeftHand",
    "RightUpperArm",
    "RightLowerArm",
    "RightHand",
    "LeftUpperLeg",
    "LeftLowerLeg",
    "LeftFoot",
    "RightUpperLeg",
    "RightLowerLeg",
    "RightFoot",
  ],
} as const;
export type AnimationRig = keyof typeof animationParts;
export type AnimationJoint = (typeof animationParts)[AnimationRig][number];
const bounded = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.isBetween({ minimum, maximum }));
const vector = (limit: number) => {
  const component = bounded(-limit, limit);
  return Schema.Tuple([component, component, component]);
};
const key = Schema.Struct({
  time: bounded(0, 30),
  rotation: vector(3600),
  position: Schema.optionalKey(vector(100)),
});
export const animationKeys = Schema.Array(key).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
);
export const animationName = Schema.String.check(
  Schema.isPattern(/\S/, { expected: "a nonblank animation name" }),
  Schema.isMaxLength(80),
  Schema.isPattern(/^[\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]+$/u, {
    expected: "an animation name containing only XML 1.0 characters",
  }),
);
const track = Schema.Struct({
  joint: Schema.Literals([...new Set([...animationParts.R6, ...animationParts.R15])]),
  keys: animationKeys,
});
export type AnimationKey = typeof key.Type;
export type AnimationTrack = typeof track.Type;
export const AnimationClip = Schema.Struct({
  version: Schema.Literal(1),
  name: animationName,
  rig: Schema.Literals(["R6", "R15"]),
  duration: bounded(0.1, 30),
  loop: Schema.Boolean,
  tracks: Schema.Array(track).check(Schema.isMinLength(1), Schema.isMaxLength(15)),
}).check(
  Schema.makeFilter(({ rig, tracks, duration }) => {
    const allowed: readonly AnimationJoint[] = animationParts[rig];
    const seen = new Set<AnimationJoint>();
    let total = 0;
    for (const [trackIndex, { joint, keys }] of tracks.entries()) {
      if (!allowed.includes(joint)) {
        return {
          path: ["tracks", trackIndex, "joint"],
          issue: `${joint} does not exist on ${rig}`,
        };
      }
      if (seen.has(joint)) {
        return {
          path: ["tracks", trackIndex, "joint"],
          issue: `Duplicate animation track for ${joint}`,
        };
      }
      seen.add(joint);
      total += keys.length;
      if (total > 2048) return { path: ["tracks"], issue: "Animation exceeds 2048 keys" };
      let last = -1;
      for (const [keyIndex, { time }] of keys.entries()) {
        if (time <= last || time > duration) {
          return {
            path: ["tracks", trackIndex, "keys", keyIndex, "time"],
            issue: `${joint} key times must increase strictly within the clip duration`,
          };
        }
        last = time;
      }
    }
    return true;
  }),
);
export type AnimationClip = typeof AnimationClip.Type;
/** The clip's upload. It is current until the clip changes again. */
export const AnimationUpload = Schema.Struct({
  animationId: Schema.String,
  current: Schema.Boolean,
});
export type AnimationUpload = typeof AnimationUpload.Type;
export const AnimationEntry = Schema.Union([
  Schema.Struct({
    file: Schema.String,
    clip: AnimationClip,
    /** Identifies the clip that the creator saw, whatever its formatting. */
    sha256: Schema.String,
    roblox: Schema.optionalKey(AnimationUpload),
  }),
  Schema.Struct({ file: Schema.String, error: Schema.String }),
]);
export type AnimationEntry = typeof AnimationEntry.Type;
export const decodeAnimation = Schema.decodeUnknownSync(Schema.fromJsonString(AnimationClip), {
  onExcessProperty: "error",
});
