import { expect, test } from "@playwright/test";

// Resource links (docs/RESOURCE-LINKS.md): an address with #/r/<project>/<kind>/<id> reopens the
// same record after a reload, and a stale link is reported without opening anything.
test.use({ storageState: { cookies: [], origins: [] } });

const KEY = "nine-classic-tales-distributed-fictional-casebook";

test("a link reopens its event, and stale links say why", async ({ page }) => {
  await page.goto(`/lum/#/r/${KEY}/occurrence/snow-birth`);
  await expect(page.locator("#occurrence-reader-title")).toHaveText("Snow White is born");
  await page.reload();
  await expect(page.locator("#occurrence-reader-title")).toHaveText("Snow White is born");

  await page.goto("/lum/#/r/another-project/occurrence/snow-birth");
  await expect(page.locator("#status")).toContainText('project "another-project"');

  await page.goto(`/lum/#/r/${KEY}/entity/nobody`);
  await expect(page.locator("#status")).toContainText('no entity "nobody"');
});

test("a project without a saved identity says so instead of guessing one", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "timeline:v2",
      JSON.stringify({ title: "Case", items: [{ id: "e1", title: "Event", start: "2020-01-01" }] }),
    );
  });
  await page.goto("/lum/#/r/case/occurrence/e1");
  await expect(page.locator("#status")).toContainText("no saved identity");
});

test("the reader copies a link to the open event", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/lum/#/r/${KEY}/occurrence/snow-birth`);
  await page.locator("#occurrence-reader-link").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`#/r/${KEY}/occurrence/snow-birth`);
});

for (const scheme of ["light", "dark"] as const) {
  test(`the copy-link button is visible and legible in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`/lum/#/r/${KEY}/occurrence/snow-birth`);
    const button = page.locator("#occurrence-reader-link");
    await expect(button).toBeVisible();
    const colours = await button.evaluate((element) => {
      const style = getComputedStyle(element);
      return { color: style.color, background: style.backgroundColor, opacity: style.opacity };
    });
    expect(colours.color).not.toBe(colours.background);
    expect(colours.opacity).toBe("1");
  });
}
