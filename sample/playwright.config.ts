import { defineConfig, devices } from "@playwright/test";

/**
 * Demo config for the sample failing suite.
 *
 * The triage reporter is loaded from the BUILT output (../dist/reporter.js),
 * so run `npm run build` once before `npm run sample:test`.
 * It needs ANTHROPIC_API_KEY in the environment; without it the reporter
 * prints a notice and skips triage (the failing tests still report normally).
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  retries: 0,
  reporter: [
    ["list"],
    ["../dist/reporter.js", { maxFailures: 5 }],
  ],
  use: {
    ...devices["Desktop Chrome"],
    trace: "retain-on-failure",
  },
});
