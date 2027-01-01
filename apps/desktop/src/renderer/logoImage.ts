import { turnImageType, turnImageTypes } from "@rofoundry/contracts";
import { messagesAtom, registry } from "./i18n/runtime.ts";

export const imageTypes = turnImageTypes.filter((type) => type !== "image/gif");

export async function logoImage(file: File) {
  const t = registry.get(messagesAtom);
  const type = turnImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (file.size > 5 * 1024 * 1024 || type !== file.type || type === "image/gif")
    throw new Error(t.projects.invalidImage);
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(t.projects.resizeError);
    const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    return canvas.toDataURL("image/png");
  } finally {
    image.close();
  }
}
