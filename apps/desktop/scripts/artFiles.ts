export const artFiles = [
  "art-blender/runner.py",
  "art-blender/inspect_model.py",
  "art-blender/import_model.py",
  "art-blender/import_animation.py",
  "art-blender/README.md",
  ...["Static", "R6", "R15", "Custom"].map((preset) => "art-blender/examples/" + preset + ".py"),
  "game-template/template/src/server/model.ts",
  "game-template/template/src/shared/animation.ts",
  "game-template/template/.gitattributes",
  "game-template/template/models/.gitkeep",
].map((path) => "packages/" + path);
