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

test("the reader copies a link to the open event", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/lum/#/r/${KEY}/occurrence/snow-birth`);
  await page.locator("#occurrence-reader-link").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`#/r/${KEY}/occurrence/snow-birth`);
});
