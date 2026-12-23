import { execFileSync } from "node:child_process";
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const origin = "http://127.0.0.1:4186";
const baseURL = `${origin}/lum/`;
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
// Keep a focused rerun from replacing the original failure and its trace.
// Playwright reads the config again in each worker.
process.env.LUM_UX_STARTED ??= new Date().toISOString().replaceAll(":", "-");
const output = `test-results/ux/${process.env.LUM_UX_STARTED}`;

export default defineConfig({
  ...base,
  testDir: "./tests/browser",
  metadata: {
    revision: git("rev-parse", "HEAD"),
    dirty: Boolean(git("status", "--porcelain")),
    baseURL,
  },
  projects: [
    ...(base.projects ?? []).map((project) => ({
      ...project,
      testMatch: [
        "ux-journey.spec.ts",
        "project-menu-a11y.spec.ts",
        "colour-scheme-contrast.spec.ts",
        "deployed-world.spec.ts",
      ],
    })),
    // These suites supply their own devices or resize the viewport.
    {
      name: "Scenario viewports",
      testMatch: [
        "back-gesture.spec.ts",
        "cluster-no-jump.spec.ts",
        "reading-mode.spec.ts",
        "view-popover.spec.mjs",
        "reader-view-link.spec.ts",
      ],
    },
  ],
  workers: 1,
  retries: 0,
  failOnFlakyTests: true,
  outputDir: `${output}/artifacts`,
  reporter: [
    ["list"],
    ["html", { outputFolder: `${output}/report`, open: "never" }],
    ["json", { outputFile: `${output}/results.json` }],
  ],
  use: {
    ...base.use,
    channel: "chromium",
    baseURL,
    storageState: {
      cookies: [],
      origins: [{ origin, localStorage: [{ name: "lum:editing", value: "on" }] }],
    },
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      "pnpm exec vp build && node scripts/copy-schemas.mjs && node scripts/generate-service-worker.mjs && pnpm preview --host 127.0.0.1 --port 4186 --strictPort",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
