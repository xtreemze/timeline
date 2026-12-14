import { devices, expect, test } from "@playwright/test";

test.use({ ...devices["Pixel 7"] });

test.beforeEach(async ({ page }) => {
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
});

test("loading the app does not add history entries", async ({ page }) => {
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => history.state)).toBeNull();
});

test("Back closes the browse sheet instead of leaving Lūm", async ({ page }) => {
  await page.locator('[aria-label="Browse timeline"]').first().click({ force: true });
  await expect(page.locator("[data-browser-open='true']")).toHaveCount(1);
  await page.goBack();
  await expect(page.locator("[data-browser-open='false']")).toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe("/lum/");
});

test("Back closes the occurrence composer opened from the timeline", async ({ page }) => {
  await page.locator(".timeline-event-terminal").first().tap();
  await expect(page.locator("[data-composer-open='true'], .is-event-focused")).not.toHaveCount(0);
  await page.goBack();
  await expect(page.locator("[data-composer-open='true'], .is-event-focused")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/lum/");
});

test("closing the sheet with its own button leaves no extra history entry", async ({ page }) => {
  await page.locator('[aria-label="Browse timeline"]').first().click({ force: true });
  await expect(page.locator("[data-browser-open='true']")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-browser-open='false']")).toHaveCount(1);
  await page.goBack();
  expect(page.url()).not.toContain("/lum/");
});
