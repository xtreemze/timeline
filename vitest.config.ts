import { defineConfig } from "vite-plus";

// Unit and contract tests (formerly node --test). Browser specs stay on Playwright.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.mjs"],
    exclude: ["tests/browser/**", "tests/highlight/**"],
    environment: "node",
    maxWorkers: 2,
    testTimeout: 30_000,
  },
});
