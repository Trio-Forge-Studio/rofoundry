import { createHash } from "node:crypto";
import {
  CommunityItem,
  decodeVfx,
  vfxMime,
  animationMime,
  rigMime,
  decodeAnimation,
  decodeRig,
} from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import { problem } from "../threads/Conversation.ts";
import { isMp3 } from "./Audio.ts";
import { decodePng, imagePreview } from "./ImagePng.ts";

function isWav(data: Buffer) {
  if (
    data.length < 44 ||
    data.toString("latin1", 0, 4) !== "RIFF" ||
    data.readUInt32LE(4) !== data.length - 8 ||
    data.toString("latin1", 8, 12) !== "WAVE"
  )
    return false;
  let format = false;
  let audio = false;
  let offset = 12;
  while (offset + 8 <= data.length) {
    const name = data.toString("latin1", offset, offset + 4);
    const length = data.readUInt32LE(offset + 4);
    if (name === "fmt " && length >= 16) format = true;
    if (name === "data" && length > 0) audio = true;
    offset += 8 + length + (length % 2);
  }
  return format && audio && offset === data.length;
}

function isEmbeddedGlb(data: Buffer) {
  if (
    data.length < 20 ||
    data.toString("latin1", 0, 4) !== "glTF" ||
    data.readUInt32LE(4) !== 2 ||
    data.readUInt32LE(8) !== data.length ||
    data.toString("latin1", 16, 20) !== "JSON"
  )
    return false;
  const end = 20 + data.readUInt32LE(12);
  if (end > data.length || end % 4 !== 0) return false;
  if (
    end !== data.length &&
    (end + 8 > data.length ||
      data.toString("latin1", end + 4, end + 8) !== "BIN\0" ||
      data.readUInt32LE(end) !== data.length - end - 8 ||
      data.length % 4 !== 0)
  )
    return false;
  const json = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(20, end));
  const model: unknown = JSON.parse(json, (key, value: unknown) => {
    if (/^(uri|url|scripts?|__proto__|constructor|prototype)$/i.test(key))
      throw problem("Community models must be self-contained.");
    return value;
  });
  return Schema.is(Schema.Struct({ asset: Schema.Struct({ version: Schema.Literal("2.0") }) }))(
    model,
  );
}

function inspect(item: CommunityItem, data: Buffer) {
  if (
    !Schema.is(CommunityItem)(item) ||
    data.length !== item.bytes ||
    createHash("sha256").update(data).digest("hex") !== item.sha256
  )
    throw problem("The community file failed its integrity check.");
  try {
    if ((item.kind === "image" || item.kind === "icon") && item.mime === "image/png") {
      const raster = decodePng(data);
      if (raster) return raster;
    }
    if (item.kind === "vfx" && item.mime === vfxMime && data.length <= 128 * 1024) {
      decodeVfx(new TextDecoder("utf-8", { fatal: true }).decode(data));
      return undefined;
    }
    if (item.kind === "rig" && item.mime === rigMime && data.length <= 256 * 1024) {
      decodeRig(new TextDecoder("utf-8", { fatal: true }).decode(data));
      return undefined;
    }
    if (item.kind === "animation" && item.mime === animationMime && data.length <= 256 * 1024) {
      decodeAnimation(new TextDecoder("utf-8", { fatal: true }).decode(data));
      return undefined;
    }
    if (item.kind === "sound") {
      if (item.mime === "audio/mpeg" && isMp3(data)) return undefined;
      if (item.mime === "audio/wav" && isWav(data)) return undefined;
    }
    if (item.kind === "model") {
      if (item.mime === "model/gltf-binary" && isEmbeddedGlb(data)) return undefined;
      if (
        item.mime === "model/fbx" &&
        data.length > 27 &&
        data.toString("latin1", 0, 23) === "Kaydara FBX Binary  \u0000\u001a\u0000"
      )
        return undefined;
    }
  } catch {
    throw problem("The community file is malformed or contains unsafe references.");
  }
  throw problem("The community file does not match its format.");
}

export function validateCommunityFile(item: CommunityItem, data: Buffer): void {
  inspect(item, data);
}

export function communityPreview(item: CommunityItem, data: Buffer) {
  const raster = inspect(item, data);
  return raster ? imagePreview(raster) : "";
}
