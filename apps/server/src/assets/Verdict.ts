import type { AssetId, AssetRevision } from "@rofoundry/contracts";

// A name can come from an agent or the community, so it stays a quoted string.
const label = (assetId: typeof AssetId.Type, { name, version }: AssetRevision) =>
  `${JSON.stringify(name)} v${version} (asset ID ${assetId})`;

export function acceptedMessage(assetId: typeof AssetId.Type, revision: AssetRevision) {
  const { robloxId } = revision;
  return `I accepted ${label(assetId, revision)}. ${
    robloxId === undefined
      ? "It is not on Roblox, because Roblox cannot take its file format."
      : `It is on Roblox as ${revision.kind} asset ${robloxId}. Use it in the game.`
  }`;
}

export const acceptedArt = (file: string, id: string, kind: "model" | "animation") =>
  `I accepted ${file} as ${kind} asset ${id}. The hub wrote ${kind}s/${file}.roblox.json. Integrate it in the game${kind === "animation" ? " with playAnimation(" + JSON.stringify(file) + ", character)" : ""}, run a playtest through the feature, and commit the source, manifest, and game files. Report any unverified behavior.`;

export const artComment = (file: string, comment: string) => `My feedback on art/${file}:

${comment}`;

export function commentMessage(
  assetId: typeof AssetId.Type,
  revision: AssetRevision,
  comment: string,
) {
  return `My feedback on ${label(assetId, revision)}:\n\n${comment}`;
}
