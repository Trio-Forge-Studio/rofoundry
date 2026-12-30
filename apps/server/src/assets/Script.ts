import * as Schema from "effect/Schema";
export const inspectionViews = ["front", "side", "back", "top"] as const;

const Count = Schema.Int.check(Schema.isGreaterThan(0));
export const ModelFacts = Schema.Struct({
  meshes: Count,
  triangles: Count,
  largestMesh: Schema.Struct({ name: Schema.String, triangles: Count }),
  materials: Schema.Int,
  size: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
});
export const ModelFile = Schema.Struct({
  mime: Schema.Literals(["model/fbx", "model/gltf-binary"]),
  data: Schema.NonEmptyString.check(Schema.isBase64()),
});
export type ModelFile = typeof ModelFile.Type;
export const ModelInspection = Schema.Struct({
  /** A PNG with one image per view. */
  sheet: Schema.NonEmptyString.check(Schema.isBase64()),
  facts: ModelFacts,
});
export type ModelInspection = typeof ModelInspection.Type;
