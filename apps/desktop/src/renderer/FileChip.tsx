import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees";
import type { ReactNode } from "react";

import charmedSprite from "./assets/charmed-icons.svg?raw";
import { WebLink, webLinkMatches } from "./WebLink.tsx";

const icons = createFileTreeIconResolver("complete");
const sprite = { __html: getBuiltInSpriteSheet("complete") + charmedSprite };

/** Artwork for the extensions that Trees has none for. */
const charmedIcons = new Map([
  ["lua", "lua"],
  ["luau", "luau"],
  ["pdf", "pdf"],
  ["rbxl", "roblox-place"],
  ["rbxlx", "roblox-place"],
  ["rbxm", "roblox-model"],
  ["rbxmx", "roblox-model"],
  ["toml", "toml"],
]);

export function FileIconSprite() {
  return <div hidden dangerouslySetInnerHTML={sprite} />;
}

export function fileIcon(path: string) {
  const icon = icons.resolveIcon("file-tree-icon-file", path.replaceAll("\\", "/"));
  const charmed = charmedIcons.get(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
  return icon.token === "default" && charmed
    ? { name: "charmed-" + charmed, token: charmed }
    : icon;
}

export function FileTypeIcon({ path }: { path: string }) {
  const icon = fileIcon(path);
  return (
    <svg aria-hidden="true" className="file-icon" data-file-type={icon.token}>
      <use href={"#" + icon.name} />
    </svg>
  );
}

export function FileChip({ children }: { children: string }) {
  return (
    <span className="file-chip">
      <FileTypeIcon path={children} />
      {children}
    </span>
  );
}

export function fileMatches(text: string) {
  const paths =
    /(?<=^|[\s(`'"[])(?:[a-z]:)?[\p{L}\p{N}_.\\/-]*\.[\w-]+(?=$|[\s)`'"\],;:!?]|\.(?=\s|$))/giu;
  return Array.from(text.matchAll(paths)).filter(
    ([path]) => !/^console\.log$/i.test(path) && fileIcon(path).token !== "default",
  );
}

export function InlineCode({ children }: { children: ReactNode }) {
  return typeof children === "string" && fileMatches(children)[0]?.[0] === children ? (
    <FileChip>{children}</FileChip>
  ) : (
    <code>{children}</code>
  );
}

function fileChips(text: string, offset: number) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of fileMatches(text)) {
    parts.push(
      text.slice(start, match.index),
      <FileChip key={offset + match.index}>{match[0]}</FileChip>,
    );
    start = match.index + match[0].length;
  }
  return [...parts, text.slice(start)];
}

export function MessageText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const { index, href } of webLinkMatches(text)) {
    parts.push(
      ...fileChips(text.slice(start, index), start),
      <WebLink key={index} href={href} className="underline underline-offset-2" />,
    );
    start = index + href.length;
  }
  return [...parts, ...fileChips(text.slice(start), start)];
}
