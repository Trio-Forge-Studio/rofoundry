import * as Schema from "effect/Schema";
import { AssetId, CommunityMime, AssetName, AssetSample } from "./assets.ts";
export * from "./rbxm.ts";

export const communityPath = "/v1/assets/community";
export const communityPageSize = 12;
export const WorktreeKind = Schema.Literals(["vfx", "animation"]);
export type WorktreeKind = typeof WorktreeKind.Type;
export const isWorktreeKind = Schema.is(WorktreeKind);
export const CommunityKind = Schema.Literals([
  "icon",
  "image",
  "model",
  "sound",
  ...WorktreeKind.literals,
]);
export const CommunityStatus = Schema.Literals(["pending", "approved", "rejected", "withdrawn"]);
export const CommunityItem = Schema.Struct({
  id: AssetId,
  sourceUrl: AssetSample.fields.sourceUrl,
  kind: CommunityKind,
  name: AssetName,
  tags: Schema.String.check(Schema.isMaxLength(240)),
  bytes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 32 * 1024 * 1024 })),
  mime: CommunityMime,
  sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  createdAt: Schema.String,
  status: CommunityStatus,
  mine: Schema.Boolean,
  favorite: Schema.Boolean,
  reported: Schema.Boolean,
  uses: Schema.Int,
});
export type CommunityItem = typeof CommunityItem.Type;
export const CommunityQuery = Schema.Struct({
  includeVfx: Schema.optionalKey(Schema.Boolean),
  includeMotion: Schema.optionalKey(Schema.Boolean),
  collection: Schema.Literals(["community", "mine", "favorites", "review"]),
  query: Schema.String.check(Schema.isMaxLength(120)),
  kind: Schema.Union([CommunityKind, Schema.Literal("all")]),
  sort: Schema.Literals(["recent", "popular"]),
  offset: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000000 })),
});
export type CommunityQuery = typeof CommunityQuery.Type;
export const CommunityPage = Schema.Struct({
  items: Schema.Array(CommunityItem),
  nextOffset: Schema.NullOr(Schema.Int),
  canReview: Schema.Boolean,
});
export type CommunityPage = typeof CommunityPage.Type;
export const CommunityAction = Schema.Union([
  Schema.Struct({ action: Schema.Literal("favorite"), id: AssetId, value: Schema.Boolean }),
  Schema.Struct({ action: Schema.Literals(["report", "withdraw", "reject"]), id: AssetId }),
  Schema.Struct({
    action: Schema.Literal("approve"),
    id: AssetId,
    name: AssetName,
    tags: CommunityItem.fields.tags,
  }),
]);
export type CommunityAction = typeof CommunityAction.Type;
