// `vp run test` replays the last pass of a package whose tests would read the same files again. A failed
// run is never replayed. `vp run --no-cache test` always runs them.
export const testTask = {
  command: "vp test run",
  // A cached task sees no variable that is missing here or in Vite+'s defaults.
  // ROFOUNDRY_TEST_* turns on the tests that use real tools, so its value is part of the cache key.
  cache: { env: ["ROFOUNDRY_*"] },
};
