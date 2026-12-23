import { expect, test } from "@playwright/test";

/** A rejected form marks the field at fault, links the message to it and clears both on typing. */
test("a rejected form ties its message to the field at fault", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
  await page.goto("/lum/");
  await page.locator("#editor-toggle").click();
  await page.getByRole("tab", { name: "Categories" }).click();
  const name = page.locator("#category-name");
  const error = page.locator("#category-form-error");
  await name.fill("");
  await page.locator("#category-form").evaluate((form: HTMLFormElement) => form.requestSubmit());

  await expect(error).toHaveText("A category name is required.");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAccessibleDescription("A category name is required.");
  await expect(name).toHaveCSS(
    "border-color",
    await error.evaluate((e) => getComputedStyle(e).color),
  );

  await name.pressSequentially("R");
  await expect(error).toBeHidden();
  await expect(name).not.toHaveAttribute("aria-invalid");
  await expect(name).toHaveAccessibleDescription("");
});
