import { expect, test } from "@playwright/test";

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} phone touch`, () => {
    test.use({
      viewport: { width: 393, height: 727 },
      hasTouch: true,
      isMobile: true,
      colorScheme,
    });

    test("occurrence composer suggestions stay tappable, centred and inside the phone viewport", async ({
      page,
    }) => {
      await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
      await page.goto("/lum/");
      const composer = page.locator("#occurrence-composer");
      await composer.locator(".compact").tap();
      const input = composer.locator('input[role="combobox"]');
      await expect(input).toBeVisible();
      const options = composer.locator(".option");
      await expect.poll(async () => options.count()).toBeGreaterThan(1);

      await input.press("ArrowDown");
      await input.press("ArrowDown");
      const geometry = await composer.evaluate((element) => {
        const root = element.shadowRoot;
        const listbox = root?.querySelector<HTMLElement>(".listbox");
        const active = root?.querySelector<HTMLElement>('.option[aria-selected="true"]');
        if (!listbox || !active) throw new Error("composer list unavailable");
        const box = listbox.getBoundingClientRect();
        const rect = active.getBoundingClientRect();
        return {
          left: box.left,
          right: box.right,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          rowHeight: rect.height,
        };
      });
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.innerWidth + 1);
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.innerWidth + 1);
      expect(geometry.rowHeight).toBeGreaterThanOrEqual(44);

      await options.nth(1).tap();
      await expect(input).toBeVisible();
      await page.screenshot({ path: `test-results/composer-phone-${colorScheme}.png` });
    });
  });
}
