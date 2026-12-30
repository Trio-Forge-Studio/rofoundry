import { defineConfig } from "vite-plus";

import { testTask } from "../../testTask.ts";
import pack from "./pack.config.ts";

export default defineConfig({
  run: { tasks: { test: testTask } },
  pack,
  test: {
    include: ["src/**/*.test.ts"],
    // Many tests start Git or Node. With a worker per thread they wait for each other until they time out.
    maxWorkers: "50%",
    // Starting a process takes up to a second on a busy Windows computer, and one test starts many.
    testTimeout: 20_000,
  },
});
