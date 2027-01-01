import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { storyArchive } from "./downloads.ts";
import { tar } from "./stories.ts";

const native = join(
  homedir(),
  ".rokit/tool-storage/anime-vanguards/r-interface/0.32.0/r-interface.exe",
);
if (
  createHash("sha256").update(readFileSync(native)).digest("hex") !==
  "aac9c6fa1e3e3483b7bbf88419e7ce5e2411c752dce9964aa276a1ba3ce62bf4"
)
  throw new Error("Expected r-interface 0.32.0 for Windows x64 from Rokit.");

const sdk = process.env["EMSDK"];
if (
  !sdk ||
  !existsSync(join(sdk, "upstream/emscripten/emscripten-version.txt")) ||
  readFileSync(join(sdk, "upstream/emscripten/emscripten-version.txt"), "utf8").trim() !==
    '"6.0.10"'
)
  throw new Error("Activate Emscripten 6.0.10 and set EMSDK to the SDK directory.");
if (!execFileSync("rustc", ["--version"], { encoding: "utf8" }).startsWith("rustc 1.99.1 "))
  throw new Error("Use Rust 1.99.1 with the wasm32-unknown-emscripten target.");

const cwd = join(homedir(), ".rofoundry-tools/r-interface-0.32.0");
const repository = "https://github.com/Anime-Vanguards/r-interface.git";
const commit = "2d7e96bee32d5bc75c236d5ec80059692541c7ec";
// The engine commit that r-interface 0.32.0 pins in native/Cargo.toml.
const engine = join(homedir(), ".rofoundry-tools/r-engine-cd3b83b");
const engineRepository = "https://github.com/Anime-Vanguards/r-engine.git";
const engineCommit = "cd3b83b3698c0d7b285ab07db215b971515e75c4";
const git = (folder: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: folder, encoding: "utf8" });
if (!existsSync(cwd)) {
  execFileSync("git", ["clone", "--depth", "1", "--branch", "v0.32.0", repository, cwd], {
    stdio: "inherit",
  });
}
if (!existsSync(engine)) {
  execFileSync("git", ["init", "--quiet", engine], { stdio: "inherit" });
  git(engine, "fetch", "--quiet", "--depth", "1", engineRepository, engineCommit);
  git(engine, "checkout", "--quiet", "--detach", "FETCH_HEAD");
}
if (git(cwd, "rev-parse", "HEAD").trim() !== commit)
  throw new Error("Unexpected r-interface checkout in " + cwd);
if (git(engine, "rev-parse", "HEAD").trim() !== engineCommit)
  throw new Error("Unexpected r-engine checkout in " + engine);

function adapt(file: string, replacements: readonly [string, string][], folder = cwd) {
  let source = file.endsWith("r-interface-web.js")
    ? readFileSync(join(folder, file), "utf8")
    : git(folder, "show", "HEAD:" + file);
  if (file === "tools/web/bundle.mjs") {
    // The server names the engine and the web module. Upstream looks for its own builds here.
    const start = source.indexOf("const { findNativeApp }");
    const end = source.indexOf("const files = stories.map(", start);
    if (start < 0 || end < 0) throw new Error("Missing r-interface build discovery");
    source =
      source.slice(0, start) +
      "const state = stateDir();\n\tproject = path.resolve(project);\n\t" +
      'const studio = studioContentRoots().find(root => fs.existsSync(path.join(root, "content", "fonts")));\n\t' +
      'if (!studio) throw new Error("no Roblox Studio install with content/fonts (fonts and rbxasset:// images come from it)");\n\t' +
      source.slice(end);
  }
  for (const [before, after] of replacements) {
    if (!source.includes(before)) throw new Error("Upstream source changed in " + file);
    source = source.replace(before, after);
  }
  // Cargo rebuilds a crate whose files have a new time, so an unchanged file stays as it is.
  if (readFileSync(join(folder, file), "utf8") !== source)
    writeFileSync(join(folder, file), source);
}

// The engine at this commit does not compile for the web: it names a module that only the
// native features build, and a Luau integer is 32 bits wide there.
adapt(
  "src/project.rs",
  [
    [
      '#[cfg(feature = "bundles")]\npub mod model_assets;\n',
      '#[cfg(feature = "bundles")]\npub mod model_assets;\n' +
        '#[cfg(not(feature = "bundles"))]\npub mod model_assets {\n' +
        '    pub const MANIFEST: &str = "asset-manifest.luau";\n' +
        "    pub(super) fn conversion_digest() -> &'static str {\n" +
        '        ""\n    }\n}\n',
    ],
  ],
  engine,
);
adapt(
  "src/meshes.rs",
  [
    [
      "            LuaValue::Integer(n) => n,\n",
      "            LuaValue::Integer(n) => i64::from(n),\n",
    ],
  ],
  engine,
);
adapt(
  "src/services/pathfinding.rs",
  [
    [
      "LuaValue::Integer(number) => Ok(*number),",
      "LuaValue::Integer(number) => Ok(i64::from(*number)),",
    ],
  ],
  engine,
);
execFileSync(process.execPath, ["tools/emulator.mjs", "link", engine], { cwd, stdio: "inherit" });

// The layer pool counts processors through a module that only the native build has.
adapt("native/src/render/scene_draw.rs", [
  [
    "        rayon::ThreadPoolBuilder::new()\n            .num_threads(crate::process::affinity_cores().clamp(1, 8))",
    '        if cfg!(not(feature = "native")) {\n            return None;\n        }\n' +
      "        rayon::ThreadPoolBuilder::new()\n            .num_threads(raster_cores().clamp(1, 8))",
  ],
  [
    "\n\nfn fill_bands_enabled() -> bool {",
    '\n#[cfg(feature = "native")]\nfn raster_cores() -> usize {\n    crate::process::affinity_cores()\n}\n' +
      '#[cfg(not(feature = "native"))]\nfn raster_cores() -> usize {\n    1\n}\n' +
      "\nfn fill_bands_enabled() -> bool {",
  ],
]);
adapt("native/src/web.rs", [
  [
    "    if margin > 0 {",
    '    argv.extend(["--rojo".into(), "/project/default.project.json".into()]);\n    if margin > 0 {',
  ],
  [
    '"engineDiagnostics": ready.get("diagnostics"),',
    '"controls": ready.get("controls"), "engineDiagnostics": ready.get("diagnostics"),',
  ],
]);
adapt("tools/web/bundle.mjs", [
  [
    'const wasm = fs.readFileSync(path.join(web, "r_interface_web.wasm"));',
    'const wasm = fs.readFileSync(path.join(web, "r-interface-web.gz.wasm"));',
  ],
  [
    "fs.writeFileSync(path.join(out, module), gzipWasm(wasm));",
    "fs.writeFileSync(path.join(out, module), wasm);",
  ],
  ['"--roots", roots.join(";")', '"--rojo", path.join(project, "default.project.json")'],
  ["roots: roots.map(virtual)", "roots: []"],
  ["const required = new Set();", "const required = new Set(files);"],
  [
    "const roots = placeRoots(project, storyPlace).filter(dir => fs.existsSync(dir));",
    'const roots = ["out","include","node_modules/@rbxts","node_modules/@flamework","map"].map(name=>path.join(project,name));',
  ],
  [
    "return required.has(path.resolve(full))",
    "return /\\.luau?$/.test(lower) || required.has(path.resolve(full))",
  ],
  // Since 0.29.0 upstream leaves Studio's fonts and built-in images out of a bundle. A Rofoundry
  // bundle is a temporary folder on the user's own machine, so it packs them from their install.
  [
    "const { resolveAll } = await import(",
    "const { resolveAll, studioContentRoots } = await import(",
  ],
  [
    'log("r-interface: the bundle has no Studio fonts or rbxasset:// images; text in Studio\'s fonts is not drawn");',
    'log("r-interface: the bundle holds Roblox Studio\'s installed fonts and built-in images: keep it on this machine");',
  ],
  [
    'const bases = [[state, "/state"], [project, "/project"], [REPO, "/r-interface"]];',
    'const bases = [[state, "/state"], [project, "/project"], [REPO, "/r-interface"], [path.resolve(studio), "/studio"]];',
  ],
  [
    '\tconst assetDir = path.join(state, "assets");',
    '\tlistTree(path.join(studio, "content", "fonts"), () => true);\n' +
      '\tlistTree(path.join(studio, "ExtraContent", "LuaPackages", "Packages", "_Index", "BuilderIcons"), (full, name) => /\\.(ttf|otf|ttc|json)$/i.test(name));\n' +
      '\tconst assetDir = path.join(state, "assets");',
  ],
  [
    "text.matchAll(/rbxassetid:\\/\\/\\d+(?:&[^\\s\"'`<>\\\\]*)?/gi)",
    "text.matchAll(/rbxassetid:\\/\\/\\d+(?:&[^\\s\"'`<>\\\\]*)?|rbxasset:\\/\\/[\\w\\-./@]+\\.(?:png|jpg|jpeg)/gi)",
  ],
  [
    "\t\t// (a built-in image is the Studio install's)\n" +
      "\t\tif (/^rbxasset:\\/\\//i.test(uri)) {\n" +
      "\t\t\tif (sceneUris.has(uri)) sceneMissing.push(uri);\n" +
      "\t\t\tcontinue;\n" +
      "\t\t}\n",
    "",
  ],
  [
    "\t\t\timageMap[uri] = virtual(result.file);\n",
    "\t\t\timageMap[uri] = virtual(result.file);\n" +
      "\t\t\t// The engine probes @2x and @3x variants of rbxasset images\n" +
      '\t\t\tif (/^rbxasset:\\/\\//i.test(uri)) for (const suffix of ["@2x", "@3x"]) include(result.file.replace(/(\\.\\w+)$/, `${suffix}$1`));\n',
  ],
  [
    'const env = { R_INTERFACE_STATE_DIR: "/state", R_INTERFACE_WEB_IMAGES: "/r-interface/web-images.json" };',
    'const env = { R_INTERFACE_STATE_DIR: "/state", R_INTERFACE_ROBLOX_CONTENT: "/studio/content", R_INTERFACE_WEB_IMAGES: "/r-interface/web-images.json" };',
  ],
]);
execFileSync(process.execPath, ["tools/native-app/build.mjs", "--wasm"], {
  cwd,
  stdio: "inherit",
  env: { ...process.env, R_INTERFACE_STATE_DIR: join(cwd, ".cache") },
});

adapt(".cache/native-app/web/r-interface-web.js", [
  [
    "eval(UTF8ToString(ptr))",
    'UTF8ToString(ptr) === "Intl.DateTimeFormat().resolvedOptions().timeZone" ? Intl.DateTimeFormat().resolvedOptions().timeZone : null',
  ],
]);

const stage = mkdtempSync(join(tmpdir(), "rofoundry-r-interface-"));
try {
  for (const file of [
    "LICENSE",
    "NOTICE",
    "THIRD_PARTY_NOTICES.md",
    "licenses/GPL-3.0.txt",
    "cli/entry.mjs",
    "cli/places.mjs",
    "cli/paths.mjs",
    "cli/assets.mjs",
    "tools/web/bundle.mjs",
    "native/web/host.js",
    "native/web/index.html",
    "data",
  ])
    cpSync(join(cwd, file), join(stage, file), { recursive: true });
  cpSync(native, join(stage, "r-interface.exe"));
  const web = join(cwd, ".cache/native-app/web");
  cpSync(join(web, "r-interface-web.js"), join(stage, "native/web/r-interface-web.js"));
  const { gzipWasm } = await import(pathToFileURL(join(cwd, "tools/web/bundle.mjs")).href);
  writeFileSync(
    join(stage, "native/web/r-interface-web.gz.wasm"),
    gzipWasm(readFileSync(join(web, "r_interface_web.wasm"))),
  );
  writeFileSync(
    join(stage, "SOURCE.txt"),
    repository +
      "\n" +
      commit +
      "\n" +
      engineRepository +
      "\n" +
      engineCommit +
      "\nModified for Rofoundry on 2026-12-21. See apps/desktop/scripts/prebuild-stories.ts for changes and build commands, and apps/desktop/scripts/stories.ts for changes made when the archive is unpacked.\n",
  );
  execFileSync(tar, ["-czf", storyArchive.file, "-C", stage, "."], { stdio: "inherit" });
} finally {
  rmSync(stage, { recursive: true, force: true });
}
