import { expect, type Locator, type Page } from "@playwright/test";

/** Tab and Shift+Tab stay inside an open modal, however far they go. */
export async function expectFocusStaysInside(page: Page, dialog: Locator) {
  const inside = () =>
    dialog.evaluate((element) => {
      let active: Element | null = document.activeElement;
      while (active) {
        if (active === element || element.contains(active)) return true;
        active = active.shadowRoot?.activeElement ?? null;
      }
      return false;
    });
  await expect.poll(inside).toBe(true);
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let press = 0; press < 14; press += 1) {
      await page.keyboard.press(key);
      expect(await inside(), `${key} press ${press + 1}`).toBe(true);
    }
  }
}
