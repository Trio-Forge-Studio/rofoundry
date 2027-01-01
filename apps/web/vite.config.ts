import { defineConfig, lazyPlugins } from "vite-plus";

import { testTask } from "../../testTask.ts";

// Points the site at another cloud Worker than wrangler.jsonc names, such as a local one. The
// build records it, so `vp preview` and `wrangler deploy` use it too. `wrangler preview` does not.
const apiOrigin = process.env.API_ORIGIN;

export default defineConfig({
  run: { tasks: { test: testTask } },
  resolve: { tsconfigPaths: true },
  build: { outDir: process.env.ROFOUNDRY_AUTH_SMOKE ? ".headless/auth" : "dist" },
  // `vp run` loads this file to look up a task. Only Vite itself needs the plugins.
  plugins: lazyPlugins(async () => {
    const [{ default: react }, { default: tailwindcss }] = await Promise.all([
      import("@vitejs/plugin-react"),
      import("@tailwindcss/vite"),
    ]);
    const shared = [react(), tailwindcss()];
    // Unit tests import plain modules; the Workers runtime and Start's server build only get in the way.
    if (process.env.VITEST) return shared;
    const [{ cloudflare }, { tanstackStart }] = await Promise.all([
      import("@cloudflare/vite-plugin"),
      import("@tanstack/react-start/plugin/vite"),
    ]);
    return [
      cloudflare({
        viteEnvironment: { name: "ssr" },
        config: apiOrigin ? { vars: { API_ORIGIN: apiOrigin } } : {},
        // The smoke scripts start several Workers at once.
        inspectorPort: false,
        persistState: false,
      }),
      tanstackStart(),
      ...shared,
    ];
  }),
});
