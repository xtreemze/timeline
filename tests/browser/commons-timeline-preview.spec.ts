import { expect, test } from "@playwright/test";

const original = "https://commons.wikimedia.org/wiki/Special:FilePath/Synthetic%20Preview.jpg";
const thumbnail = `${original}?width=128`;
const image =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="green"/></svg>';

test("Commons timeline thumbnails request a bounded preview and detail uses the original", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("https://commons.wikimedia.org/**", async (route) => {
    const url = route.request().url();
    if (url.startsWith(original)) requests.push(url);
    await route.fulfill({ contentType: "image/svg+xml", body: image });
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => typeof Reflect.get(globalThis, "TimelineAgentAPI") === "object");
  await page.locator("#import-json").setInputFiles({
    name: "commons-preview.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 4,
        title: "Synthetic preview",
        items: [
          {
            id: "synthetic-preview",
            kind: "event",
            start: "2000-01-01",
            title: "Synthetic image",
            media: [{ src: original, alt: "Synthetic original", caption: "Preserved caption" }],
          },
        ],
      }),
    ),
  });
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
  const hint = page.locator("#reading-hint-dismiss");
  if (await hint.isVisible()) await hint.click();
  const card = page.locator(".timeline-event-terminal[data-id='synthetic-preview']");
  const preview = card.locator(".timeline-event-art-image");
  await expect(preview).toHaveAttribute("src", thumbnail);
  await expect.poll(() => requests.includes(thumbnail)).toBe(true);
  expect(requests).not.toContain(original);
  await card.click();
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader).toBeVisible();
  await expect(reader.locator("img").first()).toHaveAttribute("src", original);
  await expect(reader.locator("img").first()).toHaveAttribute("alt", "Synthetic original");
  await expect.poll(() => requests.includes(original)).toBe(true);
});
