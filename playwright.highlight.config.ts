import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/highlight",
  testMatch: ["**/*.spec.ts"],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // Shared CI runners miss the strict 95% pacing check about one run in seven on identical code (#1226);
  // a retry re-measures from scratch and the thresholds are unchanged.
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [["line"]],
  timeout: 240_000,
  use: {
    baseURL: "http://localhost:5173/lum/",
    trace: "off",
    screenshot: "off",
    video: "off",
    actionTimeout: 10_000,
    // The showcase records authoring, so it starts with editing on (Lūm
    // otherwise opens projects in reading mode).
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:5173",
          localStorage: [{ name: "lum:editing", value: "on" }],
        },
      ],
    },
    headless: false,
    launchOptions: {
      args: [
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
        "--disable-frame-rate-limit",
        "--disable-gpu-vsync",
        "--window-position=0,0",
      ],
    },
  },
  expect: { timeout: 7_500 },
  outputDir: "artifacts/e2e-media/playwright",
  projects: [
    {
      name: "Desktop Showcase",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "Mobile Showcase",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
