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

test("the event form marks the date only for date problems", async ({ page }) => {
  await page.goto("/lum/");
  await page.locator("#editor-toggle").click();
  const date = page.locator("#item-date-range");
  const error = page.locator("#item-form-error");
  const submit = () =>
    page.locator("#item-form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await page.locator("#item-start-date").evaluate((input: HTMLInputElement) => {
    input.value = "";
  });
  await submit();
  await expect(error).toHaveText("Choose a calendar date.");
  await expect(date).toHaveAttribute("aria-invalid", "true");

  await date.click();
  await page.locator("#item-calendar-popover [data-slot='calendar-day'][tabindex='0']").click();
  await expect(date).not.toHaveAttribute("aria-invalid");
  await expect(error).toBeHidden();

  await page.locator("#item-title").fill("Survey");
  await page.locator("#item-media-1-src").evaluate((input: HTMLInputElement) => {
    input.value = "https://example.com/a.png";
  });
  await submit();
  await expect(error).toHaveText("Every event photo needs alt text.");
  await expect(error).toBeInViewport();
  await expect(date).not.toHaveAttribute("aria-invalid");
});
