import { expect, test } from "@playwright/test";

test("workspace root and event tags follow the live color scheme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/lum/");
  await page.evaluate(() => {
    const tag = document.createElement("span");
    tag.className = "event-tag";
    tag.textContent = "Test tag";
    document.body.append(tag);
  });
  await expect(page.locator("html")).toHaveCSS("color", "rgb(23, 23, 23)");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveCSS("color", "rgb(241, 237, 231)");
  const tagColor = await page
    .locator(".event-tag")
    .last()
    .evaluate((el) => {
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");
      ctx.fillStyle = getComputedStyle(el).color;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[0];
    });
  expect(tagColor).toBeGreaterThan(180);
});

test("standalone occurrence composer uses dark fallbacks without host theme tokens", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/component-lab.html");
  await page.evaluate(async () => {
    const modulePath = "/components/occurrence-composer.ts";
    await import(modulePath);
    const composer = document.createElement("luum-occurrence-composer");
    document.body.append(composer);
  });
  const compact = page.locator("luum-occurrence-composer .compact");
  await expect(compact).toBeVisible();
  await expect(page.locator("luum-occurrence-composer")).toHaveCSS("color", "rgb(241, 237, 231)");
  const backgroundRed = () =>
    compact.evaluate((el) => {
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");
      ctx.fillStyle = getComputedStyle(el).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[0];
    });
  expect(await backgroundRed()).toBeLessThan(80);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("luum-occurrence-composer")).toHaveCSS("color", "rgb(25, 23, 20)");
  expect(await backgroundRed()).toBeGreaterThan(200);
});
