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
export const ArtDigest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));
const MotionPeak = Schema.Struct({
  joint: Schema.NonEmptyString.check(Schema.isMaxLength(128)),
  at: Schema.Finite,
  value: Schema.Finite,
});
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
});
export const ArtEntry = Schema.Struct({
  ...ArtFacts.fields,
  file: ArtSlug,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(80)),
  kind: ArtKind,
  loop: Schema.Boolean,
  sha256: ArtDigest,
  imported: Schema.optionalKey(Schema.Boolean),
  submitted: Schema.Boolean,
  roblox: Schema.optionalKey(ArtUpload),
});
export type ArtEntry = typeof ArtEntry.Type;
