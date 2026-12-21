import * as Schema from "effect/Schema";
import { animationKeys, animationName } from "./animation.ts";

const root = "HumanoidRootPart";
const maxJoints = 48;
const maxParts = 192;
const maxKeys = 2048;
const bounded = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.isBetween({ minimum, maximum }));
const vector = (minimum: number, maximum: number) => {
  const component = bounded(minimum, maximum);
  return Schema.Tuple([component, component, component]);
};
const displacement = vector(-100, 100);
const jointName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, {
    expected:
      "a joint name starting with an ASCII letter and using up to 40 letters, digits or underscores",
  }),
);
const part = Schema.Struct({
  shape: Schema.Literals(["Block", "Ball", "Cylinder"]),
  size: vector(0.05, 100),
  position: displacement,
  rotation: Schema.optionalKey(vector(-3600, 3600)),
  color: Schema.String.check(
    Schema.isPattern(/^#[0-9A-Fa-f]{6}$/, { expected: "a #RRGGBB color" }),
  ),
  material: Schema.optionalKey(
    Schema.Literals(["SmoothPlastic", "Metal", "Wood", "Slate", "Neon"]),
  ),
}).check(
  Schema.makeFilter(({ shape, size: [x, y, z] }) => {
    if (shape === "Ball" && (x !== y || y !== z)) {
      return { path: ["size"], issue: "Ball diameters must be equal on all axes" };
    }
    if (shape === "Cylinder" && y !== z) {
      return { path: ["size"], issue: "Cylinder diameters must be equal on Y and Z" };
    }
    return true;
  }),
);
const jointSchema = Schema.Struct({
  name: jointName,
  parent: jointName,
  offset: displacement,
  parts: Schema.Array(part),
});
const track = Schema.Struct({ joint: jointName, keys: animationKeys });
const motion = Schema.Struct({
  name: animationName,
  duration: bounded(0.1, 30),
  loop: Schema.Boolean,
  tracks: Schema.Array(track).check(Schema.isMinLength(1), Schema.isMaxLength(maxJoints)),
}).check(
  Schema.makeFilter(({ duration, tracks }) => {
    const seen = new Set<string>();
    for (const [trackIndex, { joint, keys }] of tracks.entries()) {
      if (seen.has(joint)) {
        return {
          path: ["tracks", trackIndex, "joint"],
          issue: `Duplicate animation track for ${joint}`,
        };
      }
      seen.add(joint);
      let previousTime = -1;
      for (const [keyIndex, { time }] of keys.entries()) {
        if (time <= previousTime || time > duration) {
          return {
            path: ["tracks", trackIndex, "keys", keyIndex, "time"],
            issue: "Key times must increase strictly within the clip duration",
          };
        }
        previousTime = time;
      }
    }
    return true;
  }),
);
export const RigModel = Schema.Struct({
  version: Schema.Literal(1),
  name: animationName,
  rootHeight: bounded(0, 100),
  joints: Schema.Array(jointSchema).check(Schema.isMinLength(1), Schema.isMaxLength(maxJoints)),
  clips: Schema.Array(motion).check(Schema.isMaxLength(12)),
}).check(
  Schema.makeFilter(({ joints, clips }) => {
    const names = new Set<string>();
    let partCount = 0;
    for (const [jointIndex, { name, parent, parts }] of joints.entries()) {
      if (name === root || names.has(name)) {
        return {
          path: ["joints", jointIndex, "name"],
          issue: name === root ? `${root} is reserved` : `Duplicate joint name ${name}`,
        };
      }
      if (parent !== root && !names.has(parent)) {
        return {
          path: ["joints", jointIndex, "parent"],
          issue: `Parent ${parent} must be ${root} or an earlier joint`,
        };
      }
      names.add(name);
      partCount += parts.length;
      if (partCount > maxParts) {
        return { path: ["joints", jointIndex, "parts"], issue: `Rig exceeds ${maxParts} parts` };
      }
    }
    if (partCount === 0) return { path: ["joints"], issue: "Rig must have at least one part" };

    const motions = new Set<string>();
    let keyCount = 0;
    for (const [clipIndex, { name, tracks }] of clips.entries()) {
      if (motions.has(name)) {
        return { path: ["clips", clipIndex, "name"], issue: `Duplicate clip name ${name}` };
      }
      motions.add(name);
      for (const [trackIndex, { joint, keys }] of tracks.entries()) {
        if (!names.has(joint)) {
          return {
            path: ["clips", clipIndex, "tracks", trackIndex, "joint"],
            issue: `Joint ${joint} does not exist on the rig`,
          };
        }
        keyCount += keys.length;
        if (keyCount > maxKeys) {
          return {
            path: ["clips", clipIndex, "tracks", trackIndex, "keys"],
            issue: `Rig exceeds ${maxKeys} keys`,
          };
        }
      }
    }
    return true;
  }),
);
export type RigModel = typeof RigModel.Type;
export type RigMotion = typeof motion.Type;
export type RigJoint = typeof jointSchema.Type;
export type RigPart = typeof part.Type;
export const RigEntry = Schema.Union([
  Schema.Struct({ file: Schema.String, model: RigModel }),
  Schema.Struct({ file: Schema.String, error: Schema.String }),
]);
export type RigEntry = typeof RigEntry.Type;
export const decodeRig = Schema.decodeUnknownSync(Schema.fromJsonString(RigModel), {
  onExcessProperty: "error",
});
