import { defineConfig } from "vite-plus";

import { testTask } from "../../testTask.ts";
import pack from "./pack.config.ts";

export default defineConfig({
  run: { tasks: { test: testTask } },
  pack,
  test: { include: ["src/**/*.test.ts"] },
});
