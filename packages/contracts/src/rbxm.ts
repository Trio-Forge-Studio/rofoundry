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

const signature = [60, 114, 111, 98, 108, 111, 120, 33, 137, 255, 13, 10, 26, 10, 0, 0];
const decoder = new TextDecoder();

export function isRbxmContainer(bytes: Uint8Array) {
  if (bytes.length < 32 || !signature.every((value, i) => bytes[i] === value)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const classes = view.getUint32(16, true);
  if (!classes || classes > view.getUint32(20, true)) return false;
  let instances = 0;
  let parents = false;
  let offset = 32;
  while (offset + 16 <= bytes.length) {
    const tag = decoder.decode(bytes.subarray(offset, offset + 4));
    const compressed = view.getUint32(offset + 4, true);
    const size = view.getUint32(offset + 8, true);
    offset += 16;
    if (tag === "END\0")
      return (
        instances === classes &&
        parents &&
        compressed === 0 &&
        size === 9 &&
        offset + size === bytes.length &&
        decoder.decode(bytes.subarray(offset)) === "</roblox>"
      );
    if (!size || parents) return false;
    if (tag === "INST") instances++;
    if (tag === "PRNT") parents = true;
    offset += compressed || size;
  }
  return false;
}
