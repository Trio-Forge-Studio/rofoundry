import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

import { testTask } from "../../testTask.ts";

// Points the site at another cloud Worker than wrangler.jsonc names, such as a local one. The
// build records it, so `vp preview` and `wrangler deploy` use it too. `wrangler preview` does not.
const apiOrigin = process.env.API_ORIGIN;

export default defineConfig({
  run: { tasks: { test: testTask } },
  resolve: { tsconfigPaths: true },
  build: { outDir: process.env.ROFOUNDRY_AUTH_SMOKE ? ".headless/auth" : "dist" },
  plugins: [
    // Unit tests import plain modules; the Workers runtime and Start's server build only get in the way.
    process.env.VITEST
      ? []
      : cloudflare({
          viteEnvironment: { name: "ssr" },
          config: apiOrigin ? { vars: { API_ORIGIN: apiOrigin } } : {},
          // The smoke scripts start several Workers at once.
          inspectorPort: false,
          persistState: false,
        }),
    process.env.VITEST ? [] : tanstackStart(),
    react(),
    tailwindcss(),
  ],
});
