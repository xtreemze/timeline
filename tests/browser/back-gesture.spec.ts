import { devices, expect, test } from "@playwright/test";

test.use({ ...devices["Pixel 7"] });

test.beforeEach(async ({ page }) => {
  await page.route("**/__previous", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Previous page</title>" }),
  );
  await page.goto("/__previous");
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
  await page.locator('[aria-label="Browse timeline"]').first().click();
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
  // A deferred single-tap request must not reopen the composer after Back.
  await page.waitForTimeout(400);
  await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
  expect(new URL(page.url()).pathname).toBe("/lum/");
});

for (const dismissal of ["Escape", "Close button"]) {
  test(`dismissing Browse via ${dismissal} leaves no extra history entry`, async ({ page }) => {
    await page.locator("#timeline-browser-toggle").click();
    await expect(page.locator("[data-browser-open='true']")).toHaveCount(1);
    expect(await page.evaluate(() => history.state)).toEqual({ lumSurface: true });
    if (dismissal === "Escape") await page.keyboard.press("Escape");
    else await page.locator("#timeline-browser-close").click();
    await expect(page.locator("[data-browser-open='false']")).toHaveCount(1);
    // Closing calls history.back() asynchronously. Verify its traversal before
    // issuing another Back, which Chromium can otherwise coalesce with it.
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    expect(new URL(page.url()).pathname).toBe("/lum/");
    await page.goBack();
    await expect(page).toHaveURL(/\/__previous$/);
  });
}
