import catalog from "virtual:phosphor-catalog";

export const defaultIcon = "folder";
export const suggested = [
  defaultIcon,
  "code",
  "terminal-window",
  "globe",
  "hard-drives",
  "database",
  "robot",
  "sparkle",
  "monitor",
  "game-controller",
  "cube",
  "book-open",
  "flask",
  "shield",
  "rocket-launch",
  "puzzle-piece",
  "music-notes",
  "image",
  "shopping-bag",
  "git-branch",
  "flow-arrow",
  "wrench",
  "stack",
  "castle-turret",
  "crown",
  "trophy",
  "diamond",
  "coins",
  "fire",
  "lightning",
  "star",
  "heart",
  "leaf",
  "tree",
  "mountains",
  "moon",
  "sun",
  "snowflake",
  "cat",
  "fish",
  "bird",
  "ghost",
  "bug",
  "dice-five",
  "car",
  "flag",
  "target",
  "magic-wand",
  "planet",
  "sword",
  "treasure-chest",
];
const markup = new Map(Object.entries(catalog).map(([name, body]) => [name, { __html: body }]));
const names = Array.from(new Set([...suggested, ...markup.keys()]));

export function iconLabel(name: string) {
  return name.charAt(0).toUpperCase() + name.slice(1).replaceAll("-", " ");
}

export function searchIcons(query: string) {
  const term = query.toLowerCase().replace(/[\s_-]/g, "");
  if (!term) return names;
  const matches = names.filter((name) => name.replaceAll("-", "").includes(term));
  const exact = matches.findIndex((name) => name.replaceAll("-", "") === term);
  if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  return matches;
}

export default function PhosphorMark({
  name,
  size,
  color,
}: {
  name: string;
  size: number;
  color: string;
}) {
  return (
    <svg
      aria-hidden
      className="shrink-0 text-(--icon-color)"
      width={size}
      height={size}
      viewBox="0 0 256 256"
      style={{ "--icon-color": color }}
      dangerouslySetInnerHTML={markup.get(name) ?? markup.get(defaultIcon)}
    />
  );
}
