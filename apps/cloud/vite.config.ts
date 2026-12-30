import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    globalSetup: "./test-setup.ts",
    // Each test starts its own Worker and mostly waits for it, so the tests of a file overlap too.
    sequence: { concurrent: true },
  },
});
