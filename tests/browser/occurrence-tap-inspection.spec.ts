import { devices, expect, test } from "@playwright/test";

test.use({ ...devices["Pixel 7"] });

const project = {
  version: 4,
  title: "Unary occurrence fixture",
  categories: [{ id: "general", name: "General", color: "#2563EB" }],
  items: [
    { id: "unary-a", kind: "event", start: "2010-01-01", title: "Unary occurrence A", categoryId: "general" },
    { id: "unary-b", kind: "event", start: "2010-06-01", title: "Unary occurrence B", categoryId: "general" },
  ],
  stories: [{ id: "s", title: "Fixture", itemIds: ["unary-a", "unary-b"] }],
};

test("tapping an occurrence without a relationship inspects it instead of opening a blank composer", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await page.locator(".timeline-event-terminal[aria-label^='Unary occurrence A']").first().tap();
  await page.waitForTimeout(400);
  await expect(page.locator("[data-composer-open='true']")).toHaveCount(0);
  await expect(page.getByText("New occurrence", { exact: true })).toBeHidden();
});
