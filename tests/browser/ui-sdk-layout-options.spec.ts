import { expect, test } from "@playwright/test";

/** The layout options sit beside their button, stay on screen, and give focus back. */
test("layout options stay on screen, close on a press outside and return focus", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/lum/");
  const button = page.getByRole("button", { name: "Settle relationships", exact: true });
  await button.focus();
  await page.keyboard.press("ArrowDown");
  const panel = page.getByRole("dialog", { name: "D3 force options" });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel("Scope")).toBeFocused();

  const insideViewport = async () => {
    const box = await panel.boundingBox();
    const view = page.viewportSize();
    if (!(box && view)) return false;
    return (
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= view.width &&
      box.y + box.height <= view.height
    );
  };
  await expect.poll(insideViewport).toBe(true);
  // A smaller window, as when a phone turns or its keyboard opens.
  const view = page.viewportSize();
  if (!view) throw new Error("no viewport");
  await page.setViewportSize({ width: view.width, height: Math.round(view.height * 0.6) });
  await expect.poll(insideViewport).toBe(true);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(panel).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(panel).toBeHidden();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  expect(errors).toEqual([]);
});
