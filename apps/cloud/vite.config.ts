import { defineConfig } from "vite-plus";

import { testTask } from "../../testTask.ts";

export default defineConfig({
  run: { tasks: { test: testTask } },
  test: {
    globalSetup: "./test-setup.ts",
    // Each test starts its own Worker and mostly waits for it. So the tests of a file overlap, and
    // more files run at once than a CI runner has cores.
    sequence: { concurrent: true },
    maxWorkers: 8,
  },
});
