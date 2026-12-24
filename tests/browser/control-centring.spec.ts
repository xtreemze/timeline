import { expect, test } from "@playwright/test";

// The seconds field in the playback controls is "10 s": its text is the content of the control,
// so it must sit in the middle of the control, not hug one end of a field sized for four digits.
test("the playback seconds value is centred in its control", async ({ page }) => {
  await page.goto("/lum/");
  const control = page.locator(".toolbar-number-control").first();
  await expect(control).toBeAttached();
  await control.scrollIntoViewIfNeeded();
  const slack = await control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const input = element.querySelector("input");
    const unit = element.querySelector("span[aria-hidden]");
    if (!input || !unit) throw new Error("number control lost its input or unit");
    // Width of the typed digits, not of the field that holds them.
    const probe = document.createElement("span");
    const style = getComputedStyle(input);
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${style.font};font-variant-numeric:${style.fontVariantNumeric}`;
    probe.textContent = input.value;
    document.body.append(probe);
    const digits = probe.getBoundingClientRect().width;
    probe.remove();
    const inputBox = input.getBoundingClientRect();
    const unitBox = unit.getBoundingClientRect();
    const textLeft = inputBox.right - Number.parseFloat(style.paddingRight) - digits;
    return { left: textLeft - box.left, right: box.right - unitBox.right };
  });
  expect(Math.abs(slack.left - slack.right)).toBeLessThanOrEqual(2);
});
