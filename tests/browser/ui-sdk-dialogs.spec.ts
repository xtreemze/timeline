import { expect, type Page, test } from "@playwright/test";
import { expectFocusStaysInside } from "./focus-containment.ts";

const pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors.length = 0;
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof Reflect.get(globalThis, "TimelineAgentAPI")?.getProject === "function",
  );
});

test.afterEach(() => expect(pageErrors).toEqual([]));

async function openEditRequest(page: Page) {
  const opener = page.locator("#suggest-change-toggle");
  await opener.evaluate((button: HTMLButtonElement) => {
    button.focus();
    button.click();
  });
  const dialog = page.getByRole("dialog", { name: "Suggest a change" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("edit request sheet", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("keeps focus inside and starts in the note", async ({ page }) => {
    const dialog = await openEditRequest(page);
    await expect(dialog.locator("textarea[name=note]")).toBeFocused();
    await expectFocusStaysInside(page, dialog);
  });

  test("Escape and a press outside close it", async ({ page }) => {
    const dialog = await openEditRequest(page);
    const scrim = await page.locator("#edit-request-sheet ui-dialog-backdrop").boundingBox();
    expect(scrim).toMatchObject({ x: 0, y: 0, ...page.viewportSize() });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.locator("#edit-request-sheet")).not.toHaveAttribute("open", "");

    await openEditRequest(page);
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
  });
});

test("the account dialog keeps focus inside and hands it back to the project menu", async ({
  page,
}) => {
  await page.locator("#project-menu-toggle").click();
  await page.locator("#hosted-account-open").click();
  const dialog = page.getByRole("dialog", { name: "Account" });
  await expect(dialog.getByRole("textbox", { name: "Private workspace address" })).toBeFocused();
  await expectFocusStaysInside(page, dialog);
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(page.locator("#project-menu-toggle")).toBeFocused();
});
