import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** What a game made before these files synced needs before it can play them. */
export async function playerSetup(
  folder: string,
  template: string,
  { what, player, directory, service }: Record<"what" | "player" | "directory" | "service", string>,
) {
  const [source, project] = await Promise.all(
    [player, "default.project.json"].map((file) =>
      readFile(join(folder, file), "utf8").catch(() => ""),
    ),
  );
  const mapped = new RegExp(`"\\$path"\\s*:\\s*"${directory}"`).test(project!);
  if (source && mapped) return undefined;
  return {
    note: `This game cannot play ${what} yet. Make these changes first. Keep an empty ${directory}/.gitkeep so the folder always exists.`,
    ...(!source && { file: player, source: await readFile(join(template, player), "utf8") }),
    ...(!mapped && {
      project: `In default.project.json, add "${service}": { "$path": "${directory}" } under ReplicatedStorage.`,
    }),
  };
}
