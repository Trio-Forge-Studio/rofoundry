import { strict as effectStrict } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "vite-plus";

const GENERATED = [
  "**/dist/**",
  "**/dist-electron/**",
  "**/node_modules/**",
  "pnpm-lock.yaml",
  "**/routeTree.gen.ts",
];

const RENDERER = "apps/desktop/src/renderer";
/** The import of a desktop design system component, such as `./ui/button.tsx`. */
const UI_IMPORT = "(^|/)ui/[a-zA-Z]+\\.tsx$";
const FORBIDDEN_ELEMENTS = [
  { element: "button", message: "Use Button, IconButton, Row or Pressable from ui/." },
  { element: "input", message: "Use Input, SearchField, Checkbox or Slider from ui/." },
  { element: "textarea", message: "Use Textarea from ui/input.tsx." },
  { element: "select", message: "Use Select from ui/select.tsx." },
  { element: "dialog", message: "Use DialogPopup from ui/dialog.tsx." },
];

export default defineConfig({
  // A cached task: it replays a passing check until a file that the check read changes.
  run: { tasks: { check: "effect-tsgo vp check" } },
  fmt: {
    // Drizzle Kit writes the migrations and their snapshots.
    ignorePatterns: [...GENERATED, "apps/server/drizzle/**", "apps/cloud/drizzle/**"],
    sortPackageJson: {},
  },
  lint: {
    ignorePatterns: GENERATED,
    // Only the Effect build of Oxlint knows the Effect plugin, so lint runs through `effect-tsgo vp`.
    plugins: ["eslint", "oxc", "react", "unicorn", "typescript", ...(effectStrict.plugins ?? [])],
    jsPlugins: ["@shadcn/lint"],
    settings: { shadcn: { componentImports: [UI_IMPORT] } },
    // A rule is an error or it is off. Nobody fixes a warning.
    categories: {
      correctness: "error",
      suspicious: "error",
      perf: "error",
    },
    rules: {
      ...effectStrict.rules,
      // Atoms, the SQL client and the Node runtime are all marked unstable in Effect 4.2. We use them on purpose.
      "effecttsgo/unstable-api-usage": "off",
      "effecttsgo/experimental-api-usage": "off",
      "effecttsgo/schema-class-missing-brand": "off",
      // The JSX runtime imports React by itself.
      "react/react-in-jsx-scope": "off",
      // Effect code closes over values inside `Effect.sync` and `acquireRelease` callbacks all the time.
      "unicorn/consistent-function-scoping": "off",
    },
    overrides: [
      {
        // The desktop look lives in the theme (styles.css) and in ui/. A feature composes them with
        // Tailwind classes. See docs/design-system.md.
        files: [`${RENDERER}/**/*.{ts,tsx}`],
        rules: {
          "eslint/no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["*.css"],
                  message: "Write Tailwind classes. styles.css is the only stylesheet of the app.",
                },
              ],
            },
          ],
          "react/forbid-elements": ["error", { forbid: FORBIDDEN_ELEMENTS }],
          "shadcn/no-restyle": [
            "error",
            {
              allow: ["layout"],
              contracts: [
                {
                  // Their look belongs to the feature that uses them.
                  pattern: "^(Pressable|TooltipTrigger)$",
                  allow: ["layout", "color", "typography", "spacing", "shape", "effects", "motion"],
                },
              ],
            },
          ],
          "shadcn/no-raw-colors": "error",
          // A panel has its own width. Its colors, text sizes, spacing and radii come from the theme.
          "shadcn/no-arbitrary-values": ["error", { allow: ["layout"] }],
          "shadcn/no-inline-styles": "error",
          "shadcn/no-unknown-classes": "error",
          "shadcn/require-static-classes": "error",
        },
      },
      {
        // The components own their look.
        files: [`${RENDERER}/ui/**`],
        rules: {
          "react/forbid-elements": "off",
          "shadcn/no-restyle": "off",
          "shadcn/no-arbitrary-values": "off",
          "shadcn/require-static-classes": "off",
        },
      },
      {
        // A drawing with its own fixed colors.
        files: [`${RENDERER}/StarterBrick.tsx`],
        rules: { "shadcn/no-raw-colors": "off" },
      },
      {
        // Test markup is not part of the app.
        files: [`${RENDERER}/**/*.test.tsx`],
        rules: { "react/forbid-elements": "off" },
      },
      {
        // A test is its own entry point: it builds its layers and provides them itself.
        files: ["**/*.test.ts"],
        rules: { "effecttsgo/strict-effect-provide": "off" },
      },
    ],
    options: {
      reportUnusedDisableDirectives: "error",
      typeAware: true,
      typeCheck: true,
    },
  },
});
