import * as Schema from "effect/Schema";

export const ArtUpload = Schema.Struct({
  id: Schema.String,
  current: Schema.Boolean,
});
export type ArtUpload = typeof ArtUpload.Type;

export const ArtSlug = Schema.String.check(
  Schema.isPattern(/^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$)[a-z0-9]+(?:-[a-z0-9]+)*$/),
  Schema.isMaxLength(64),
);
export const ArtKind = Schema.Literals(["model", "animation"]);
export const ArtPreset = Schema.Literals(["R6", "R15", "Static", "Custom"]);
/** Roblox plays a clip over the clips of a lower priority. */
export const ArtPriority = Schema.Literals([
  "Idle",
  "Movement",
  "Action",
  "Action2",
  "Action3",
  "Action4",
]);
export const ArtDigest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));
const MotionPeak = Schema.Struct({
  joint: Schema.NonEmptyString.check(Schema.isMaxLength(128)),
  at: Schema.Finite,
  value: Schema.Finite,
});
const Label = Schema.String.check(Schema.isMaxLength(256));
const Triple = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]);
/** What an agent needs to continue a scene that it did not write. */
export const ArtScene = Schema.Struct({
  triangles: Schema.Int,
  size: Triple,
  count: Schema.Int,
  objects: Schema.Array(
    Schema.Struct({
      name: Label,
      triangles: Schema.Int,
      center: Triple,
      size: Triple,
      materials: Schema.Array(Label),
      bone: Schema.optionalKey(Label),
      skinned: Schema.optionalKey(Schema.Boolean),
    }),
  ).check(Schema.isMaxLength(200)),
  materials: Schema.Array(Schema.Struct({ name: Label, color: Schema.Array(Schema.Finite) })).check(
    Schema.isMaxLength(100),
  ),
  warnings: Schema.Array(Schema.String.check(Schema.isMaxLength(400))).check(
    Schema.isMaxLength(40),
  ),
});
export type ArtScene = typeof ArtScene.Type;
export const ArtFacts = Schema.Struct({
  motion: Schema.optionalKey(
    Schema.Struct({
      samples: Schema.Int,
      stepDegrees: MotionPeak,
      stepStuds: MotionPeak,
      seamDegrees: Schema.optionalKey(MotionPeak),
      seamStuds: Schema.optionalKey(MotionPeak),
    }),
  ),
  rig: Schema.NonEmptyString.check(Schema.isMaxLength(128)),
  duration: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 3600 })),
  joints: Schema.Array(Schema.String.check(Schema.isMaxLength(128))).check(Schema.isMaxLength(512)),
  scene: Schema.optionalKey(ArtScene),
  /** Seconds shown by the sheet of a clip, in reading order. */
  sheetTimes: Schema.optionalKey(Schema.Array(Schema.Finite).check(Schema.isMaxLength(16))),
  markers: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({ name: Schema.String.check(Schema.isMaxLength(128)), at: Schema.Finite }),
    ).check(Schema.isMaxLength(256)),
  ),
  keyframes: Schema.optionalKey(Schema.Int),
});
export const ArtEntry = Schema.Struct({
  motion: ArtFacts.fields.motion,
  rig: ArtFacts.fields.rig,
  duration: ArtFacts.fields.duration,
  joints: ArtFacts.fields.joints,
  file: ArtSlug,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(80)),
  kind: ArtKind,
  loop: Schema.Boolean,
  priority: Schema.optionalKey(ArtPriority),
  markers: ArtFacts.fields.markers,
  sha256: ArtDigest,
  imported: Schema.optionalKey(Schema.Boolean),
  /** The model that an animation was made for. */
  model: Schema.optionalKey(ArtSlug),
  roblox: Schema.optionalKey(ArtUpload),
});
export type ArtEntry = typeof ArtEntry.Type;
/** A manifest that nobody can read. The other assets stay available. */
export const ArtProblem = Schema.Struct({ file: ArtSlug, error: Schema.String });
export const isArtProblem = Schema.is(ArtProblem);
export const ArtRow = Schema.Union([ArtEntry, ArtProblem]);
export type ArtRow = typeof ArtRow.Type;
