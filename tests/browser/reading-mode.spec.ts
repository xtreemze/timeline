import { expect, type Page, test } from "@playwright/test";

// A first visit: nothing in storage, so Lūm starts in reading mode.
test.use({ storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Reading fixture",
  categories: [{ id: "violence", name: "Kidnappings, killings and attacks", color: "#B91C1C" }],
  items: [
    {
      id: "e1",
      kind: "event",
      start: "2010-05-04",
      title: "GEAS releases Fernando at Tiloarque",
      description: "Released in a house search; no captures.",
      categoryId: "violence",
      tags: [{ label: "Release" }],
    },
    { id: "e2", kind: "event", start: "2010-06-14", title: "Warning call recorded", categoryId: "violence" },
  ],
  stories: [{ id: "s1", title: "May 2010 rescue", itemIds: ["e1", "e2"] }],
  entities: [
    { id: "geas", type: "organization", name: "GEAS" },
    { id: "fernando", type: "person", name: "Fernando Velasco Laínez" },
  ],
  places: [{ id: "teg", name: "Tegucigalpa", geometry: { type: "Point", coordinates: [-87.2, 14.07] }, crs: "OGC:CRS84" }],
  relationships: [
    { id: "r1", subjectId: "geas", objectId: "fernando", predicate: "rescues", placeId: "teg", itemIds: ["e1"] },
  ],
};

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(() => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object");
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
}

const terminal = (page: Page, id: string) =>
  page.locator(`.timeline-event-terminal[data-id='${id}']`).first();

test("selecting an event opens a read-only details panel, not the editor", async ({ page }) => {
  await openFixture(page);
  await expect(page.locator("#editor-toggle")).toBeHidden();
  await expect(page.locator("#occurrence-composer")).toBeHidden();

  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader).toBeVisible();
  await expect(reader.getByRole("heading", { name: "GEAS releases Fernando at Tiloarque" })).toBeVisible();
  await expect(reader).toContainText("4 May 2010 · Tegucigalpa");
  await expect(reader).toContainText("GEAS rescues Fernando Velasco Laínez");
  await expect(page.locator("[data-composer-open='true']")).toHaveCount(0);

  await page.goBack();
  await expect(reader).toBeHidden();
  await expect(page).toHaveURL(/\/lum\/$/);
});

test("Edit event turns editing on and opens the editor for that event", async ({ page }) => {
  await openFixture(page);
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  await page.getByRole("button", { name: "Edit event" }).click();
  await expect(page.getByRole("complementary", { name: "Event details" })).toBeHidden();
  await expect(page.locator("[data-composer-open='true']")).toHaveCount(1);
  await expect(page.locator("#editor-toggle")).toBeVisible();
});

test("stories are listed in the header without opening search", async ({ page }) => {
  await openFixture(page);
  const strip = page.getByRole("navigation", { name: "Stories" });
  await expect(strip).toBeVisible();
  await strip.getByRole("button", { name: "May 2010 rescue" }).click();
  await expect(page.locator("#story-focus-title")).toHaveText("May 2010 rescue");
});

test("arrow keys move through events while the details panel is open", async ({ page }) => {
  await openFixture(page);
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader.getByRole("heading")).toHaveText("GEAS releases Fernando at Tiloarque");
  await page.keyboard.press("ArrowRight");
  await expect(reader.getByRole("heading")).toHaveText("Warning call recorded");
  await page.keyboard.press("ArrowLeft");
  await expect(reader.getByRole("heading")).toHaveText("GEAS releases Fernando at Tiloarque");
});

test("a horizontal swipe on the details panel moves to the next event", async ({ page }) => {
  await openFixture(page);
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await reader.locator("#occurrence-reader-body").evaluate((body) => {
    const box = body.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const init = { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, clientY: y };
    body.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: box.right - 20 }));
    body.dispatchEvent(new PointerEvent("pointerup", { ...init, clientX: box.left + 20 }));
  });
  await expect(reader.getByRole("heading")).toHaveText("Warning call recorded");
});

test("reading mode keeps the toolbar to what a reader needs", async ({ page }) => {
  await openFixture(page);
  await expect(page.getByRole("button", { name: "Arrange relationships" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Settle relationships" })).toBeHidden();
  await expect(page.locator("#timeline-auto-seconds")).toBeHidden();
  await expect(page.getByRole("button", { name: "Zoom timeline out" })).toBeVisible();
});

test("a first-visit hint explains how to read, and stays dismissed", async ({ page }) => {
  await openFixture(page);
  const hint = page.getByRole("note", { name: "How to read this timeline" });
  await expect(hint).toBeVisible();
  await hint.getByRole("button", { name: "Got it" }).click();
  await expect(hint).toBeHidden();
  await page.reload();
  await expect(page.locator("#timeline-view")).toBeVisible();
  await expect(hint).toBeHidden();
});
