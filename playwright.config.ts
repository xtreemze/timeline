import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  failOnFlakyTests: Boolean(process.env.CI),
  testDir: "./tests",
  testMatch: ["**/*.spec.ts", "**/*.spec.mjs"],
  testIgnore: ["**/pages-runtime.spec.ts", "**/highlight/**"],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["html"], ["github"]],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // Lūm opens projects in reading mode. Existing suites exercise authoring,
    // so they start with editing on; reading-mode specs reset this.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:5173",
          localStorage: [{ name: "lum:editing", value: "on" }],
        },
      ],
    },
  },

  projects: [
    {
      name: "Desktop Chrome",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "Mobile Chrome",
      use: { ...devices["Pixel 5"], hasTouch: true },
    },
    {
      name: "Mobile Chrome Landscape",
      use: {
        ...devices["Pixel 5"],
        hasTouch: true,
        viewport: { width: 851, height: 393 },
      },
    },
    {
      name: "Tablet Touch",
      use: {
        ...devices["Desktop Chrome"],
        hasTouch: true,
        viewport: { width: 1024, height: 768 },
      },
    },
    {
      name: "Reduced Motion",
      use: {
        ...devices["Desktop Chrome"],
        reducedMotion: "reduce",
      },
    },
  ],

  webServer: {
    command: "pnpm dev",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
