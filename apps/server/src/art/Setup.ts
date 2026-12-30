import { readFile } from "node:fs/promises";
import { join } from "node:path";

const loaders = [
  {
    file: "src/server/model.ts",
    current: /\.draft/,
    folder: "models",
    mapping: `Under ServerStorage, add "Models": { "$path": "models" }.`,
  },
  {
    file: "src/shared/animation.ts",
    current: /IsA\("KeyframeSequence"\)/,
    folder: "animations",
    mapping: `Under ReplicatedStorage, add "Animations": { "$path": "animations" }.`,
  },
];
const removed = /\b(?:animation_validate|rig_validate|asset_script|art_submit)\b/;

/** What a game made from an older starter needs before it can load models and animations. */
export async function gameSetup(folder: string, template: string) {
  const read = (file: string) => readFile(join(folder, file), "utf8").catch(() => "");
  const [project, instructions] = await Promise.all([
    read("default.project.json"),
    read("AGENTS.md"),
  ]);
  const files: Record<string, string> = {};
  const mappings: string[] = [];
  for (const { file, current, folder: directory, mapping } of loaders) {
    // eslint-disable-next-line no-await-in-loop -- Two small files.
    if (!current.test(await read(file)))
      // eslint-disable-next-line no-await-in-loop -- Two small files.
      files[file] = await readFile(join(template, file), "utf8");
    if (!new RegExp(`"\\$path"\\s*:\\s*"${directory}"`).test(project)) mappings.push(mapping);
  }
  const outdated = removed.test(instructions);
  const missing = Object.keys(files).length > 0 || mappings.length > 0;
  if (!missing && !outdated) return undefined;
  return {
    ...(missing
      ? {
          note: "This game cannot load models and animations yet. Make these changes first, and keep a .gitignore in models (*.draft.json) and animations (*.rbxmx) so that both folders always exist. If the game still plays animations/*.animation.json, keep its src/shared/animation.ts and save the new file as src/shared/clip.ts.",
          files,
          ...(mappings.length ? { "default.project.json": mappings.join(" ") } : {}),
        }
      : {}),
    ...(outdated
      ? {
          instructions:
            "The AGENTS.md of this game names tools that no longer exist. Use the art_* tools for every model and animation instead.",
        }
      : {}),
  };
}
