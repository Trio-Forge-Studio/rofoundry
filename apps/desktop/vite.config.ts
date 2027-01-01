import { availableParallelism } from "node:os";
import { releaseDefine } from "@rofoundry/contracts/release";
import { defineConfig, lazyPlugins, type Plugin } from "vite-plus";

import { interfaceIcons } from "./scripts/interfaceIcons.ts";
import { phosphorCatalog } from "./scripts/phosphorCatalog.ts";
import { bundleTask, testTask } from "../../testTask.ts";
import pack from "./pack.config.ts";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "connect-src ws://127.0.0.1:* blob: story://local",
  "script-src 'self' 'wasm-unsafe-eval' story://local/host.js story://local/r-interface-web.js",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
].join("; ");

// Only for the built page. The dev server injects inline scripts for hot reload.
const contentSecurityPolicy = (): Plugin => ({
  name: "rofoundry:content-security-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY },
      injectTo: "head-prepend",
    },
  ],
});

export default defineConfig({
  // The built page is loaded from a file URL, so asset paths must be relative.
  base: "./",
  define: releaseDefine(process.env.ROFOUNDRY_RELEASE_CHANNEL),
  // `vp run` loads this file to look up a task. Only Vite itself needs the plugins.
  plugins: lazyPlugins(async () => {
    const [{ default: react }, { default: tailwindcss }] = await Promise.all([
      import("@vitejs/plugin-react"),
      import("@tailwindcss/vite"),
    ]);
    return [
      {
        name: "rofoundry:interface-icons",
        transformIndexHtml: async (html) =>
          html.replace("</body>", (await interfaceIcons()) + "</body>"),
      },
      phosphorCatalog(),
      react({ compiler: { logDiagnostics: true } }),
      tailwindcss(),
      contentSecurityPolicy(),
    ];
  }),
  server: { host: "127.0.0.1", port: 5183 },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  pack,
  run: {
    tasks: {
      test: testTask,
      bundle: bundleTask("vp build", "vp pack"),
      // The renderer of the UI stories is 120 MB, so it stays out of the cache. The script skips an
      // archive that is already unpacked.
      build: { command: "node scripts/stories.ts", dependsOn: ["bundle"], cache: false },
    },
  },
  test: {
    // Four workers already use over 1 GiB. Keep Vitest's lower limit on small machines.
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
  },
});
