import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees";
import type { ReactNode } from "react";

import { WebLink, webLinkMatches } from "./WebLink.tsx";

const icons = createFileTreeIconResolver("complete");
const sprite = { __html: getBuiltInSpriteSheet("complete") };

export function FileIconSprite() {
  return <div hidden dangerouslySetInnerHTML={sprite} />;
}

export function fileIcon(path: string) {
  return icons.resolveIcon("file-tree-icon-file", path.replaceAll("\\", "/"));
}

export function FileChip({ children }: { children: string }) {
  const icon = fileIcon(children);
  return (
    <span className="file-chip" data-file-type={icon.token}>
      <svg aria-hidden="true" className="file-icon">
        <use href={"#" + icon.name} />
      </svg>
      {children}
    </span>
  );
}

export function fileMatches(text: string) {
  const paths =
    /(?<=^|[\s(`'"[])(?:[a-z]:)?[\p{L}\p{N}_.\\/-]*\.[\w-]+(?=$|[\s)`'"\],;:!?]|\.(?=\s|$))/giu;
  return Array.from(text.matchAll(paths)).filter(
    ([path]) =>
      !/^console\.log$/i.test(path) &&
      (/\.(?:luau?|rbxlx?|rbxmx?|toml)$/i.test(path) || fileIcon(path).token !== "default"),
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
