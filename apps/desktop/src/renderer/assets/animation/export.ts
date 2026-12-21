import type { AnimationClip, RigModel } from "@rofoundry/contracts";
import { animationXml, rigXml } from "@rofoundry/contracts/motion";

function downloadFilename(name: string, fallback: string): string {
  const safe = name.normalize().replaceAll(/[^\p{L}\p{M}\p{N} _-]+/gu, "-");
  const stem = Array.from(safe)
    .slice(0, 60)
    .join("")
    .replaceAll(/^[ _-]+|[ _-]+$/g, "");
  const reserved = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i.test(stem);
  return (reserved ? "_" + stem : stem || fallback) + ".rbxmx";
}

function downloadXml(xml: string, filename: string): void {
  const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}

export function downloadAnimation(clip: AnimationClip): void {
  downloadXml(animationXml(clip), downloadFilename(clip.name, "animation"));
}

export function downloadRig(model: RigModel): void {
  downloadXml(rigXml(model), downloadFilename(model.name, "rig"));
}
