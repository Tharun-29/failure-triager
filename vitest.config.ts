import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only our unit tests — never the Playwright sample suite, which uses the
    // @playwright/test runner, not vitest.
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
