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

export const acceptedAnimation = (file: string, animationId: string) => {
  const slug = file.slice(0, -".animation.json".length);
  return `I accepted animations/${file}. It is on Roblox as Animation asset ${animationId}, and the hub wrote that ID to animations/${slug}.roblox.json. Check that a feature of the game calls playAnimation(${JSON.stringify(slug)}, character) and that a playtest proved it by triggering that feature. If not, do that now. Then commit both files with the feature, so the next published build plays the clip. If playtest cannot run, commit them anyway and tell me that it is not proven in the game.`;
};

export const animationComment = (file: string, comment: string) =>
  `My feedback on animations/${file}:\n\n${comment}`;

export function commentMessage(
  assetId: typeof AssetId.Type,
  revision: AssetRevision,
  comment: string,
) {
  return `My feedback on ${label(assetId, revision)}:\n\n${comment}`;
}
