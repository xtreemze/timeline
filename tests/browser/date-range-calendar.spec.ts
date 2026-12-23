import { expect, type Page, test } from "@playwright/test";

const pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors.length = 0;
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/lum/");
  await page.locator("#editor-toggle").click();
  await expect(page.locator("#item-date-range")).toBeVisible();
});

test.afterEach(() => expect(pageErrors).toEqual([]));

const day = (page: Page, date: string) =>
  page.locator(`#item-calendar-popover [role="gridcell"][data-value="${date}"]`);

async function showMonth(page: Page, year: string, month: string) {
  await page.locator("#item-calendar-year").fill(year);
  await page.locator("#item-calendar-year").press("Tab");
  await page.locator("#item-calendar-month").selectOption(month);
}

test("a date in any year can be picked, and focus returns to the field", async ({ page }) => {
  const field = page.locator("#item-date-range");
  await field.click();
  const calendar = page.locator("#item-calendar-popover");
  await expect(calendar).toBeVisible();
  await showMonth(page, "976", "4");
  await expect(calendar.getByRole("columnheader")).toHaveCount(7);
  await day(page, "0976-04-03").click();
  await expect(calendar).toBeHidden();
  await expect(page.locator("#item-start-date")).toHaveValue("0976-04-03");
  await expect(field).toBeFocused();

  await field.press("Enter");
  await expect(day(page, "0976-04-03")).toBeFocused();
  await expect(day(page, "0976-04-03")).toHaveAttribute("aria-selected", "true");
});

test("arrow, Home, End and page keys move between days", async ({ page }) => {
  await page.locator("#item-date-range").click();
  await showMonth(page, "2026", "9");
  await day(page, "2026-09-16").click();
  await page.locator("#item-date-range").press("Enter");
  await expect(day(page, "2026-09-16")).toBeFocused();
  for (const [key, date] of [
    ["ArrowRight", "2026-09-17"],
    ["ArrowDown", "2026-09-24"],
    ["Home", "2026-09-21"],
    ["End", "2026-09-27"],
    ["PageDown", "2026-10-27"],
    ["Shift+PageUp", "2025-10-27"],
  ] as const) {
    await page.keyboard.press(key);
    await expect(day(page, date)).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#item-calendar-popover")).toBeHidden();
  await expect(page.locator("#item-start-date")).toHaveValue("2026-09-16");
  // Escape closes the calendar only, not the editor around it.
  await expect(page.locator("#item-date-range")).toBeVisible();
});

test("a range takes two presses in either order, and Clear empties it", async ({ page }) => {
  await page.locator("#item-kind").selectOption("range");
  await page.locator("#item-date-range").click();
  await showMonth(page, "2026", "9");
  await day(page, "2026-09-18").click();
  await expect(page.locator("#item-start-date")).toHaveValue("2026-09-18");
  await expect(page.locator("#item-calendar-popover")).toBeVisible();
  await day(page, "2026-09-14").click();
  await expect(page.locator("#item-calendar-popover")).toBeHidden();
  await expect(page.locator("#item-start-date")).toHaveValue("2026-09-14");
  await expect(page.locator("#item-end-date")).toHaveValue("2026-09-18");

  await page.locator("#item-date-range").click();
  await expect(day(page, "2026-09-16")).toHaveAttribute("aria-selected", "true");
  await page.locator("#item-calendar-clear").click();
  await expect(page.locator("#item-calendar-popover")).toBeHidden();
  await expect(page.locator("#item-start-date")).toHaveValue("");
  await expect(page.locator("#item-end-date")).toHaveValue("");
});

test("every day is a full touch target inside the window", async ({ page, isMobile }) => {
  await page.locator("#item-date-range").click();
  await showMonth(page, "2026", "9");
  const box = await page.locator("#item-calendar-popover").boundingBox();
  const cell = await day(page, "2026-09-30").boundingBox();
  const size = page.viewportSize();
  if (!box || !cell || !size) throw new Error("The calendar was not laid out.");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  if (isMobile) expect(Math.min(cell.width, cell.height)).toBeGreaterThanOrEqual(44);
});
