// `vp run test` replays the last pass of a package whose tests would read the same files again. A failed
// run is never replayed. `vp run --no-cache test` always runs them.
export const testTask = {
  command: "vp test run",
  // A cached task sees no variable that is missing here or in Vite+'s defaults.
  // ROFOUNDRY_TEST_* turns on the tests that use real tools, so its value is part of the cache key.
  cache: { env: ["ROFOUNDRY_*"] },
};

/**
 * A bundling step that puts the last result back while the files it read and the ROFOUNDRY_* values
 * stay the same. The app bundles clean their own folder, so what is in it never decides.
 */
export const bundleTask = (...command: string[]) => ({
  command,
  cache: {
    env: ["ROFOUNDRY_*"],
    input: [{ auto: true }, "!dist/**", "!dist-electron/**"],
  },
});
