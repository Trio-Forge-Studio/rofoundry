import * as Schema from "effect/Schema";

export const rbxmMime = "application/x-roblox-model";
export const NativeVfx = Schema.Struct({
  module: Schema.String.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]{0,95}$/)),
  preset: Schema.Union([
    Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/)),
  ]),
});
export type NativeVfx = typeof NativeVfx.Type;
