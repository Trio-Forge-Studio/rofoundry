import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees";
import { createContext, use, type ReactNode } from "react";

import { maxPreviewFolders } from "@rofoundry/contracts";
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

/** Opens a file in the viewer. Absent where a chip only names a file, such as inside a web link. */
export const OpenFile = createContext<((path: string) => void) | undefined>(undefined);

const opaque =
  /\.(?:7z|avi|blend|dll|docx?|exe|fbx|flac|glb|gz|m4a|mkv|mov|mp3|mp4|ogg|otf|pdf|pptx?|rar|rbxl|rbxm|sqlite|tar|ttf|wasm|wav|webm|woff2?|xlsx?|zip)$/i;

/** The file at `path`, shown by its name or by the text of the link to it. */
export function FileChip({ path, children }: { path?: string; children: string }) {
  const open = use(OpenFile);
  const file = path ?? children;
  const content = (
    <>
      <FileTypeIcon path={file} />
      {children}
    </>
  );
  if (!open || opaque.test(file)) return <span className="file-chip">{content}</span>;
  return (
    <button
      type="button"
      className="file-chip"
      data-file={file}
      title={file === children ? undefined : file}
      onClick={() => open(file)}
    >
      {content}
    </button>
  );
}

/** The path a Markdown link or image points to, without its line number. */
export function linkedFile(address: string) {
  let path = address;
  try {
    path = decodeURIComponent(address);
  } catch {
    // A path may hold a bare percent sign.
  }
  path = path.replace(/#.*$|(?::\d+){1,2}$/, "");
  // A scheme has two letters or more, and a drive has one.
  if (/^[a-z][\w+.-]+:|^[\\/]{2}/i.test(path)) return undefined;
  return fileIcon(path).token === "default" ? undefined : path;
}

/** The folders a reply names, and those of the files it names. */
export function mentionedFolders(text: string) {
  const paths =
    /(?<=^|[\s(`'"[])(?:[a-z]:)?[\p{L}\p{N}_.\\/-]*[\\/][\p{L}\p{N}_.\\/-]*(?=$|[\s)`'"\],;:!?])/giu;
  const folders = Array.from(text.matchAll(paths), ([match]) => {
    const path = match.replace(/\.$/, "");
    return /\.[\w-]+$/.test(path) ? path.replace(/[^\\/]+$/, "") : path;
  });
  return [...new Set(folders)].filter(Boolean).slice(0, maxPreviewFolders);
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
